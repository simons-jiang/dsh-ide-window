/**
 * Styles for every surface this plugin draws.
 *
 * Colours come from the host theme's alias tokens so the panel inherits light
 * and dark themes without a second palette; the only literal colours are the
 * language tints the file icons carry, which are artwork.
 */

const IDE_CSS = `
.iw-root {
  /* The panel is the positioning container for its own overlays: a fixed popup
     would keep covering the conversation composer after the panel is hidden. */
  position: relative;
  isolation: isolate;
  display: flex;
  flex-direction: column;
  height: 100%;
  min-height: 0;
  box-sizing: border-box;
  /* Shipped entry pages clear the macOS window strip (traffic lights) with this
     documented variable; the conversation owns its own header instead. */
  padding-top: var(--dsh-frame-top-clearance, 0px);
  background: var(--dsw-alias-bg-base, #1b1d21);
  color: var(--dsw-alias-label-primary, #e6e8ec);
  font-family: ui-sans-serif, system-ui, -apple-system, "Segoe UI", "PingFang SC", "Microsoft YaHei", sans-serif;
  font-size: 12.5px;
  overflow: hidden;
}
.iw-toolbar {
  display: flex;
  align-items: center;
  gap: 4px;
  height: 40px;
  padding: 0 8px;
  flex: 0 0 auto;
  border-bottom: 1px solid var(--dsw-alias-border-l1, #2c3038);
  background: var(--dsw-specific-sidebar-fill, var(--dsw-alias-bg-layer-1, #212429));
}
/* 返回对话：网页版是工具栏最左边的图标按钮；桌面端窗口条下方属于插件自己的
   顶部留白（--dsh-frame-top-clearance），把它放到侧栏控件（leading clearance）
   右边，才占得上左上角的空位。窗口条不存在的网页环境仍留在工具栏里。 */
.iw-back-chat {
  flex: none;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 28px;
  height: 28px;
  min-width: 0;
  padding: 0;
  border: none;
  border-radius: var(--dsw-radius-sm);
  background: transparent;
  color: var(--dsw-alias-label-secondary);
  cursor: pointer;
}
@media (hover: hover) {
  .iw-back-chat:hover { background: var(--dsw-alias-interactive-bg-hover); }
}
.iw-back-chat:focus-visible {
  outline: 2px solid var(--dsw-alias-brand-primary, #5b9dff);
  outline-offset: 1px;
}
html[data-platform='darwin'] .iw-root .iw-back-chat,
html[data-windows-titlebar] .iw-root .iw-back-chat {
  position: absolute;
  z-index: 6;
  -webkit-app-region: no-drag;
}
/* macOS 的 leadingSeat 也是 top: 11px；clearance 已经把控件后的 8px 空气算进去，
   所以直接接在它后面就是同样的 8px 节奏。 */
html[data-platform='darwin'] .iw-root .iw-back-chat {
  top: 11px;
  left: var(--dsh-frame-leading-clearance, 8px);
}
html[data-windows-titlebar] .iw-root .iw-back-chat {
  top: calc((var(--dsh-frame-top-clearance, 0px) - 28px) / 2);
  left: 8px;
}
/* 右侧栏里的代码工作区：栏内没有窗口标题条，工具栏在窄栏里允许横向滚动。 */
.iw-root--sidebar {
  width: 100%;
  min-width: 0;
  padding-top: 0;
}
.iw-root--sidebar .iw-toolbar {
  overflow-x: auto;
  overflow-y: hidden;
  scrollbar-width: thin;
}
.iw-root--sidebar .iw-toolbar > * {
  flex: 0 0 auto;
}
html[data-platform='darwin'] .iw-root--sidebar .iw-back-chat,
html[data-windows-titlebar] .iw-root--sidebar .iw-back-chat {
  position: static;
  top: auto;
  left: auto;
}
.iw-project {
  position: relative;
  display: flex;
  align-items: center;
  gap: 6px;
  min-width: 0;
  padding: 0 4px 0 2px;
  font-weight: 600;
  font-size: 13.5px;
  letter-spacing: 0.01em;
}
.iw-project-name {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  max-width: 240px;
}
.iw-project-path {
  color: var(--dsw-alias-label-secondary, #98a0ad);
  font-weight: 400;
  font-size: 11px;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  max-width: 320px;
  direction: rtl;
  text-align: left;
}
.iw-spacer { flex: 1 1 auto; min-width: 6px; }
.iw-btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 5px;
  height: 26px;
  min-width: 26px;
  padding: 0 7px;
  border: 1px solid transparent;
  border-radius: 6px;
  background: transparent;
  color: var(--dsw-alias-label-secondary, #98a0ad);
  font: inherit;
  font-size: 12px;
  cursor: pointer;
  transition: background 90ms ease, color 90ms ease, border-color 90ms ease;
}
.iw-btn:hover {
  background: var(--dsw-alias-bg-layer-2, #2a2e35);
  color: var(--dsw-alias-label-primary, #e6e8ec);
}
.iw-btn:active { background: var(--dsw-alias-bg-layer-1, #212429); }
.iw-btn.on {
  color: var(--dsw-alias-brand-primary, #5b9dff);
  background: color-mix(in srgb, var(--dsw-alias-brand-primary, #5b9dff) 14%, transparent);
}
.iw-btn.primary {
  color: var(--dsw-alias-label-primary, #e6e8ec);
  border-color: var(--dsw-alias-border-l1, #2c3038);
}
.iw-btn:focus-visible {
  outline: 2px solid var(--dsw-alias-brand-primary, #5b9dff);
  outline-offset: 1px;
}
/* 快捷键等提示不再等原生 title：IdeQuickTip 用同一份文字画这个气泡。 */
.iw-quicktip {
  position: fixed;
  z-index: 1100;
  box-sizing: border-box;
  width: max-content;
  max-width: min(360px, calc(100vw - 24px));
  max-height: calc(100vh - 24px);
  overflow: auto;
  padding: 3px 7px;
  border-radius: var(--dsw-radius-sm);
  background: var(--dsw-alias-tooltip-bg);
  color: var(--dsw-alias-tooltip-label);
  font: inherit;
  font-size: 13px;
  line-height: 20px;
  white-space: pre-line;
  overflow-wrap: break-word;
  pointer-events: none;
  animation: iw-quicktip-in 150ms var(--ds-ease-in-out);
}
@keyframes iw-quicktip-in {
  from { opacity: 0; }
}
@media (prefers-reduced-motion: reduce) {
  .iw-quicktip { animation: none; }
}
.iw-workarea {
  flex: 1 1 auto;
  min-height: 0;
  display: flex;
  flex-direction: column;
}

.iw-body {
  display: flex;
  flex: 1 1 auto;
  min-height: 0;
  overflow: hidden;
}
.iw-tree {
  display: flex;
  flex-direction: column;
  min-width: 0;
  flex: 0 0 auto;
  border-right: 1px solid var(--dsw-alias-border-l1, #2c3038);
  background: var(--dsw-specific-sidebar-fill, var(--dsw-alias-bg-layer-1, #212429));
}
.iw-search {
  display: flex;
  align-items: center;
  gap: 6px;
  margin: 8px 8px 6px;
  padding: 0 8px;
  height: 31px;
  border: 1px solid var(--dsw-alias-border-l1, #2c3038);
  border-radius: 6px;
  background: var(--dsw-alias-bg-base, #1b1d21);
}
.iw-search input {
  flex: 1 1 auto;
  min-width: 0;
  border: 0;
  background: transparent;
  color: inherit;
  font: inherit;
  font-size: 14px;
  outline: none;
}
.iw-search input::placeholder { color: var(--dsw-alias-label-secondary, #98a0ad); opacity: 0.75; }

/* One workspace-search result: name first, its directory dimmed beside it. */
.iw-result {
  display: flex;
  align-items: baseline;
  gap: 8px;
  width: 100%;
  padding: 4px 10px 4px 12px;
  border: 0;
  background: transparent;
  color: var(--dsw-alias-label-primary, #e6e8ec);
  font: inherit;
  text-align: left;
  cursor: pointer;
  white-space: nowrap;
  overflow: hidden;
}
.iw-result:hover, .iw-result:focus-visible { background: var(--dsw-alias-bg-layer-2, #2a2e35); }
.iw-result-name { flex: 0 1 auto; overflow: hidden; text-overflow: ellipsis; }
.iw-result-dir {
  flex: 1 1 auto;
  overflow: hidden;
  text-overflow: ellipsis;
  color: var(--dsw-alias-label-secondary, #98a0ad);
  font-size: 12px;
}
.iw-tree-scroll {
  flex: 1 1 auto;
  overflow: auto;
  padding: 2px 0 10px;
}
.iw-tree-tools {
  display: flex;
  justify-content: flex-end;
  gap: 2px;
  padding: 4px 8px 0;
}
.iw-tree-tool {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 24px;
  height: 24px;
  border: 0;
  border-radius: 6px;
  background: transparent;
  color: var(--dsw-alias-label-secondary, #98a0ad);
  cursor: pointer;
}
.iw-tree-tool:hover {
  background: var(--dsw-alias-bg-layer-2, #2a2e35);
  color: var(--dsw-alias-label-primary, #e6e8ec);
}
.iw-row.flash { animation: iw-flash 1.2s ease-out; }
@keyframes iw-flash {
  from { background: color-mix(in srgb, var(--dsw-alias-brand-primary, #5b9dff) 35%, transparent); }
  to { background: transparent; }
}
.iw-row {
  display: flex;
  align-items: center;
  gap: 5px;
  height: var(--iw-row-height, 27px);
  padding-right: 8px;
  white-space: nowrap;
  cursor: pointer;
  user-select: none;
  color: var(--dsw-alias-label-primary, #e6e8ec);
}
.iw-row:hover { background: var(--dsw-alias-bg-layer-2, #2a2e35); }
.iw-row.active {
  background: color-mix(in srgb, var(--dsw-alias-brand-primary, #5b9dff) 18%, transparent);
}
.iw-row.dim { color: var(--dsw-alias-label-secondary, #98a0ad); }
.iw-row .iw-twisty {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 16px;
  height: 16px;
  flex: 0 0 auto;
  color: var(--dsw-alias-label-secondary, #98a0ad);
}
/* Git status on the tree: a changed file reads blue-green, a new one brown-red.
   These are semantic editor colours, not theme surfaces. */
.iw-row .iw-name.vcs-modified { color: #2fa79a; }
.iw-row .iw-name.vcs-added { color: #b35f3d; }

.iw-row .iw-icon { display: inline-flex; flex: 0 0 auto; }
.iw-row .iw-name {
  overflow: hidden;
  text-overflow: ellipsis;
}
.iw-row .iw-note {
  margin-left: auto;
  padding-left: 8px;
  font-size: 12px;
  color: var(--dsw-alias-label-secondary, #98a0ad);
  opacity: 0.8;
}
.iw-hint {
  padding: 10px 12px;
  color: var(--dsw-alias-label-secondary, #98a0ad);
  font-size: 13px;
  line-height: 1.5;
}
.iw-hint.error { color: var(--dsw-alias-state-error-primary, #e5646a); }
.iw-resizer {
  flex: 0 0 4px;
  cursor: col-resize;
  background: transparent;
}
.iw-resizer:hover { background: var(--dsw-alias-brand-primary, #5b9dff); opacity: 0.5; }
.iw-editor {
  display: flex;
  flex-direction: column;
  flex: 1 1 auto;
  min-width: 0;
  min-height: 0;
  background: var(--dsw-alias-bg-base, #1b1d21);
}
.iw-tabs {
  display: flex;
  align-items: stretch;
  height: 35px;
  flex: 0 0 auto;
  overflow-x: auto;
  overflow-y: hidden;
  border-bottom: 1px solid var(--dsw-alias-border-l1, #2c3038);
  background: var(--dsw-specific-sidebar-fill, var(--dsw-alias-bg-layer-1, #212429));
  scrollbar-width: none;
}
.iw-tabs::-webkit-scrollbar { height: 0; }
.iw-tab {
  display: flex;
  align-items: center;
  gap: 6px;
  padding: 0 8px 0 10px;
  max-width: 230px;
  border-right: 1px solid var(--dsw-alias-border-l1, #2c3038);
  background: transparent;
  color: var(--dsw-alias-label-secondary, #98a0ad);
  cursor: pointer;
  user-select: none;
  position: relative;
  flex: 0 0 auto;
}
.iw-tab:hover { background: var(--dsw-alias-bg-layer-2, #2a2e35); }
.iw-tab.active {
  background: var(--dsw-alias-bg-base, #1b1d21);
  color: var(--dsw-alias-label-primary, #e6e8ec);
}
.iw-tab.active::after {
  content: "";
  position: absolute;
  left: 0; right: 0; top: 0;
  height: 2px;
  background: var(--dsw-alias-brand-primary, #5b9dff);
}
.iw-tab .iw-tab-label {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  font-size: 13.5px;
}
.iw-tab .iw-tab-close {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 20px;
  height: 20px;
  border: 0;
  border-radius: 5px;
  background: transparent;
  color: inherit;
  cursor: pointer;
  opacity: 0.72;
  flex: 0 0 auto;
}
.iw-tab .iw-tab-close:hover { opacity: 1; background: var(--dsw-alias-bg-layer-2, #2a2e35); }
.iw-tab.chat { max-width: none; padding-right: 10px; }
.iw-crumbs {
  display: flex;
  align-items: center;
  gap: 2px;
  height: 28px;
  padding: 0 10px;
  flex: 0 0 auto;
  border-bottom: 1px solid var(--dsw-alias-border-l1, #2c3038);
  font-size: 13px;
  color: var(--dsw-alias-label-secondary, #98a0ad);
  overflow: hidden;
  white-space: nowrap;
}
.iw-crumbs .iw-crumb-file { color: var(--dsw-alias-label-primary, #e6e8ec); }
.iw-crumbs .iw-crumb-dirs {
  overflow: hidden;
  text-overflow: ellipsis;
  min-width: 0;
}
.iw-code {
  position: relative;
  flex: 1 1 auto;
  min-height: 0;
  overflow: auto;
}
.iw-code-view { position: relative; display: flex; flex-direction: column; flex: 1 1 auto; min-height: 0; }
/* 文件内查找条：浮在代码右上角，不占代码行。 */
.iw-find-bar {
  position: absolute;
  top: 6px;
  right: 22px;
  z-index: 6;
  display: flex;
  align-items: center;
  gap: 4px;
  padding: 4px 6px;
  border-radius: var(--dsw-radius-md, 8px);
  background: var(--dsw-specific-menu, var(--dsw-alias-bg-layer-2, #202226));
  box-shadow: var(--dsw-elevation-prominent, 0 8px 24px rgba(0, 0, 0, 0.35));
  border: 0.5px solid var(--dsw-alias-border-l2, rgba(255, 255, 255, 0.12));
  font-size: 12.5px;
  color: var(--dsw-alias-label-primary, #e6e8ec);
}
.iw-find-bar.invalid .iw-find-input { border-color: var(--dsw-alias-state-error-primary, #e06c75); }
.iw-find-input {
  width: 190px;
  height: 24px;
  padding: 0 6px;
  border-radius: var(--dsw-radius-sm, 5px);
  border: 0.5px solid var(--dsw-alias-border-l1, rgba(255, 255, 255, 0.14));
  background: var(--dsw-alias-bg-layer-1, #16181c);
  color: inherit;
  font: inherit;
  outline: none;
}
.iw-find-input:focus { border-color: var(--dsw-alias-brand-primary, #5b9dff); }
.iw-find-tool {
  min-width: 22px;
  height: 22px;
  padding: 0 4px;
  border: 0;
  border-radius: var(--dsw-radius-sm, 5px);
  background: transparent;
  color: var(--dsw-alias-label-tertiary, #81858c);
  font: inherit;
  cursor: pointer;
}
.iw-find-tool:hover { background: var(--dsw-alias-bg-layer-3, rgba(255, 255, 255, 0.08)); color: var(--dsw-alias-label-primary, #e6e8ec); }
.iw-find-tool.on { background: color-mix(in srgb, var(--dsw-alias-brand-primary, #5b9dff) 26%, transparent); color: var(--dsw-alias-label-primary, #e6e8ec); }
.iw-find-count {
  min-width: 46px;
  text-align: center;
  color: var(--dsw-alias-label-secondary, #98a0ad);
  font-variant-numeric: tabular-nums;
}
/* 命中：深色底 + 当前项更重；颜色与语法色互不干扰。 */
.iw-find-hit {
  background: color-mix(in srgb, var(--dsw-alias-brand-primary, #5b9dff) 40%, #000 12%);
  border-radius: 2px;
  color: inherit;
}
.iw-find-hit.current {
  background: color-mix(in srgb, var(--dsw-alias-brand-primary, #5b9dff) 72%, #000 10%);
  box-shadow: 0 0 0 1px var(--dsw-alias-brand-primary, #5b9dff);
}
.iw-code-inner { min-width: 100%; }
.iw-line {
  display: flex;
  align-items: flex-start;
  height: var(--iw-code-line-height, 20px);
  min-width: 100%;
  white-space: pre;
}
.iw-line:hover { background: color-mix(in srgb, var(--dsw-alias-label-primary, #e6e8ec) 5%, transparent); }
.iw-line.hit {
  background: color-mix(in srgb, var(--dsw-alias-brand-primary, #5b9dff) 20%, transparent);
  box-shadow: inset 2px 0 0 var(--dsw-alias-brand-primary, #5b9dff);
}
/* The VCS change bar, left of the line number: added, modified, deleted. */
.iw-vcs {
  flex: 0 0 auto;
  width: 3px;
  align-self: stretch;
  background: transparent;
}
.iw-vcs.a { background: #3fa55a; }
.iw-vcs.m { background: #3b7dd8; }
.iw-vcs.d { background: #c95c5c; }
.iw-blame {
  flex: 0 0 auto;
  width: 168px;
  padding-right: 10px;
  text-align: right;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  color: var(--dsw-alias-label-secondary, #98a0ad);
  font-size: 11px;
  opacity: 0.85;
  user-select: none;
  border-right: 1px solid var(--dsw-alias-border-l1, rgba(255, 255, 255, 0.08));
}
.iw-blame.b { background: color-mix(in srgb, var(--dsw-alias-label-primary, #e6e8ec) 4%, transparent); }
.iw-ln {
  flex: 0 0 auto;
  width: 56px;
  padding-right: 12px;
  text-align: right;
  color: var(--dsw-alias-label-secondary, #98a0ad);
  opacity: 0.55;
  user-select: none;
}
.iw-src { flex: 0 0 auto; padding-right: 24px; }
/* Code Vision: usage/implementation counts and the last commit, after the line. */
.iw-vision {
  flex: 0 0 auto;
  margin-left: 18px;
  color: var(--dsw-alias-label-tertiary, #7c8592);
  opacity: 0.8;
  user-select: none;
  font-style: italic;
}
/* Syntax colours are their own layer: a palette sets --iw-syn-* because a
   keyword colour that reads on #282a36 is unreadable on #ffffff. The literals
   are the DSH-palette defaults for "follow DSH". */
/* 语法色是单独一层：主题通过 --iw-syn-* 覆盖，因为关键字色在 #282a36 上好看、
   放到白底上就读不清。括号里的兜底值是「跟随 DSH」时的默认色。 */
/* 关键字斜体（Material 主题的约定），注释本来就斜体。 */
.iw-kw { color: var(--iw-syn-keyword, #cf8ee6); font-style: italic; }
.iw-str { color: var(--iw-syn-string, #9ddc8b); }
.iw-num { color: var(--iw-syn-number, #e0b072); }
.iw-com { color: var(--iw-syn-comment, #6d7683); font-style: italic; }
.iw-ann { color: var(--iw-syn-annotation, var(--iw-syn-function, #8fd7d0)); }
.iw-type { color: var(--iw-syn-type, #7fc8f0); }
.iw-fn { color: var(--iw-syn-function, #8fd7d0); }
.iw-punct { color: var(--iw-syn-punct, var(--dsw-alias-label-secondary, #98a0ad)); }
/* 形参：签名与正文里的同名形参同一个颜色（由 ideMarkParamScopes 保证）。
   主题把 --iw-syn-param 指到数字色（Material 的做法）。 */
.iw-param { color: var(--iw-syn-param, var(--iw-syn-number, #e0b072)); }
/* 常量：Material 里和数字同色 */
.iw-const { color: var(--iw-syn-number, #e0b072); }
/* 静态成员（Upper.member 这种访问、static 声明）：Material 用斜体表示 */
.iw-static { font-style: italic; }

/* 括号按嵌套层级分色：每套主题定义 10 个括号色（--iw-br-0..9，色相 36° 一档），
   超过 10 层回到第 0 档。兜底值是深色主题那一组，没选主题时也能分辨。
   注意：这个文件整体是模板字符串，注释里不能出现反引号。 */
.iw-br.level-0, .iw-pa.level-0 { color: var(--iw-br-0, #e87373); }
.iw-br.level-1, .iw-pa.level-1 { color: var(--iw-br-1, #e8b973); }
.iw-br.level-2, .iw-pa.level-2 { color: var(--iw-br-2, #d1e873); }
.iw-br.level-3, .iw-pa.level-3 { color: var(--iw-br-3, #8ae873); }
.iw-br.level-4, .iw-pa.level-4 { color: var(--iw-br-4, #73e8a2); }
.iw-br.level-5, .iw-pa.level-5 { color: var(--iw-br-5, #73e8e8); }
.iw-br.level-6, .iw-pa.level-6 { color: var(--iw-br-6, #73a2e8); }
.iw-br.level-7, .iw-pa.level-7 { color: var(--iw-br-7, #8a73e8); }
.iw-br.level-8, .iw-pa.level-8 { color: var(--iw-br-8, #d173e8); }
.iw-br.level-9, .iw-pa.level-9 { color: var(--iw-br-9, #e873b9); }
/* 圆括号更密，淡一档，别盖住花括号的结构。 */
.iw-pa { opacity: 0.78; }

.iw-sym { cursor: pointer; border-radius: 3px; }
.iw-sym:hover {
  background: color-mix(in srgb, var(--dsw-alias-brand-primary, #5b9dff) 22%, transparent);
}
.iw-pop {
  position: fixed;
  z-index: 60;
  width: 500px;
  max-height: 340px;
  display: flex;
  flex-direction: column;
  background: var(--dsw-alias-bg-overlay, #23262b);
  border: 1px solid var(--dsw-alias-border-l2, #3a3f48);
  border-radius: 10px;
  box-shadow: 0 16px 40px rgba(0, 0, 0, 0.45);
  overflow: hidden;
  font-size: 12.5px;
}
/* 弹窗抓手：标题栏可以拖，按钮/输入框照常点击。 */
.iw-pop-head, .iw-setup-title, .iw-palette-handle {
  cursor: grab;
  touch-action: none;
}
.iw-pop-head:active, .iw-setup-title:active, .iw-palette-handle:active { cursor: grabbing; }
.iw-palette-handle {
  flex: 0 0 auto;
  height: 8px;
}
.iw-pop-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  padding: 7px 10px;
  border-bottom: 1px solid var(--dsw-alias-border-l1, #2c3038);
  background: var(--dsw-specific-sidebar-fill, var(--dsw-alias-bg-layer-1, #212429));
}
.iw-pop-name { font-weight: 600; font-family: ui-monospace, monospace; }
.iw-pop-count { color: var(--dsw-alias-label-secondary, #98a0ad); font-size: 11.5px; }
.iw-pop-body { overflow: auto; padding: 4px; }
.iw-pop-usage {
  width: auto;
  max-height: none;
  position: fixed;
}
.iw-pop-usage .iw-pop-body { flex: 1 1 auto; min-height: 0; }
.iw-pop-resize {
  position: absolute;
  right: 3px;
  bottom: 3px;
  width: 14px;
  height: 14px;
  cursor: nwse-resize;
  opacity: .55;
  border-right: 2px solid var(--dsw-alias-label-caption, #8b93a1);
  border-bottom: 2px solid var(--dsw-alias-label-caption, #8b93a1);
  border-bottom-right-radius: 3px;
}
.iw-pop-resize:hover { opacity: .95; }

.iw-pop-section + .iw-pop-section { margin-top: 4px; }

/* While a file is open, the rest of the page is not selectable: Cmd+A then
   selects the file (gutter columns included), and a drag cannot escape the
   editor. Form fields keep their own text selection. */
/* 代码工作区占中栏时，收起后的导航窄条整条藏掉：Web 端主区域本来就有限，
   左边再留一条 56px 的图标条只会看着脏。收起态由 DSH 外壳的
   data-sidebar-collapsed 表示——用户自己把导航栏展开后这条规则就不再命中，
   面板工具栏那个「显示/隐藏左侧导航栏」按钮照常可用。
   sidebarCol 是 DSH 的 CSS Module class 后缀（前缀是构建哈希）。 */
html[data-iw-code-open] [data-sidebar-collapsed] > [class*="sidebarCol"] {
  display: none !important;
}

html.iw-select-code,
html.iw-select-code body * {
  -webkit-user-select: none;
  user-select: none;
}
html.iw-select-code .iw-code,
html.iw-select-code .iw-code *,
/* The floating card is a reading surface too: without this, the code view's
   global "no selection" class made its transcript unselectable. */
html.iw-select-code .iw-float,
html.iw-select-code .iw-float *,
html.iw-select-code .iw-md,
html.iw-select-code .iw-md *,
html.iw-select-code input,
html.iw-select-code textarea,
html.iw-select-code [contenteditable="true"] {
  -webkit-user-select: text;
  user-select: text;
}
html.iw-select-code .iw-code .iw-vcs,
html.iw-select-code .iw-code .iw-ln,
html.iw-select-code .iw-code .iw-blame,
html.iw-select-code .iw-code .iw-vision {
  -webkit-user-select: none;
  user-select: none;
}

/* The call chain: method cards joined by rounded elbows, mind-map style. */
.iw-pop:focus { outline: none; }
.iw-pop-chain { width: 600px; max-width: 94vw; }
.iw-pop-chain .iw-pop-body { max-height: min(62vh, 540px); overflow-x: hidden; }

.iw-settings-maven {
  display: flex;
  flex-direction: column;
  gap: 3px;
  padding: 6px 0;
  border-top: 0.5px solid var(--dsw-alias-border-l1, rgba(255, 255, 255, 0.06));
}
.iw-settings-maven-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
}
.iw-settings-hint {
  font-size: 11.5px;
  line-height: 1.5;
  color: var(--dsw-alias-label-secondary, #8b93a1);
  word-break: break-all;
}
.iw-lsp-list {
  margin: 6px 0 2px;
  border-top: 1px solid var(--dsw-alias-border-l1, rgba(127, 127, 127, .18));
}
.iw-lsp-row {
  padding: 7px 0;
  border-bottom: 1px solid var(--dsw-alias-border-l1, rgba(127, 127, 127, .18));
}
.iw-lsp-head {
  display: flex;
  align-items: center;
  gap: 8px;
  flex-wrap: wrap;
}
.iw-lsp-lang {
  font-size: 12.5px;
  color: var(--dsw-alias-label-primary, inherit);
}
/* 状态 + 安装/卸载 是一组：换行时整组下去，别把「安装」「卸载」拆到两行。 */
.iw-lsp-actions {
  display: flex;
  align-items: center;
  gap: 8px;
  flex: 0 0 auto;
  margin-left: auto;
  white-space: nowrap;
}
.iw-lsp-meta {
  flex: 1 1 auto;
  min-width: 160px;
  font-size: 11.5px;
  color: var(--dsw-alias-label-caption, #8b93a1);
}
.iw-lsp-desc {
  margin-top: 2px;
  font-size: 11.5px;
  color: var(--dsw-alias-label-tertiary, #8b93a1);
  word-break: break-all;
}
.iw-lsp-state {
  padding: 1px 7px;
  border-radius: 999px;
  border: 1px solid var(--dsw-alias-border-l2, rgba(127, 127, 127, .25));
  font-size: 11px;
  color: var(--dsw-alias-label-caption, #8b93a1);
}
.iw-lsp-state.ok { color: #2fa79a; border-color: #2fa79a; }
.iw-lsp-state.missing { color: #b35f3d; border-color: #b35f3d; }
/* 命令在、但还没被 DSH 接上：比「未检测」实，比「已连接」淡。 */
.iw-lsp-state.installed { color: var(--dsw-alias-label-primary, inherit); }
.iw-lsp-state.absent { color: #b35f3d; border-color: #b35f3d; }
.iw-lsp-state.unknown { opacity: .75; }
.iw-lsp-cmd {
  display: flex;
  align-items: flex-start;
  gap: 8px;
  margin-top: 4px;
}
.iw-lsp-cmd .iw-btn {
  flex: 0 0 auto;
  white-space: nowrap;
}
.iw-lsp-cmd-text {
  flex: 1 1 auto;
  min-width: 0;
  padding: 5px 8px;
  border-radius: 6px;
  border: 1px solid var(--dsw-alias-border-l1, rgba(127, 127, 127, .2));
  background: var(--dsw-alias-bg-layer-2, rgba(127, 127, 127, .06));
  color: var(--dsw-alias-label-primary, inherit);
  font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
  font-size: 11.5px;
  line-height: 1.4;
  white-space: pre-wrap;
  word-break: break-all;
}
.iw-lsp-guide {
  margin-top: 6px;
}
.iw-lsp-guide-actions {
  display: flex;
  gap: 6px;
  margin-bottom: 4px;
}
.iw-lsp-guide-text {
  width: 100%;
  box-sizing: border-box;
  min-height: 120px;
  padding: 6px 8px;
  border-radius: 6px;
  border: 1px solid var(--dsw-alias-border-l1, rgba(127, 127, 127, .2));
  background: var(--dsw-alias-bg-layer-2, rgba(127, 127, 127, .06));
  color: var(--dsw-alias-label-primary, inherit);
  font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
  font-size: 11.5px;
  line-height: 1.45;
  resize: vertical;
}
.iw-settings-hint-path {
  color: var(--dsw-alias-label-primary, #e6e8ec);
  font-variant-numeric: tabular-nums;
}
.iw-settings-hint.warn {
  color: #d9a441;
}
.iw-settings-hint.warn .iw-settings-hint-path {
  color: #d9a441;
}

.iw-settings-input {
  flex: 1;
  min-width: 0;
  max-width: 320px;
  padding: 4px 8px;
  border: 1px solid var(--dsw-alias-border-l2, rgba(255, 255, 255, 0.14));
  border-radius: var(--dsw-radius-md, 6px);
  background: var(--dsw-alias-bg-layer-2, rgba(255, 255, 255, 0.05));
  color: var(--dsw-alias-label-primary, #e6e8ec);
  font: inherit;
  font-size: 12.5px;
}
.iw-settings-input::placeholder {
  color: var(--dsw-alias-label-secondary, #8b93a1);
}
.iw-settings-input:focus {
  outline: none;
  border-color: var(--dsw-alias-border-l3, rgba(255, 255, 255, 0.28));
}

.iw-chain-roots {
  display: flex;
  flex-direction: column;
  gap: 10px;
}
.iw-chain-rule {
  padding: 2px 8px 6px;
  color: var(--dsw-alias-label-tertiary, #6f7783);
  font-size: 11px;
}

/* Shown when the chain was built from text matches instead of the engine. */
.iw-chain-note {
  padding: 0 8px 6px;
  color: var(--dsw-alias-label-tertiary, #6f7783);
  font-size: 11px;
  opacity: 0.9;
}
.iw-chain-node { position: relative; }
.iw-chain-node + .iw-chain-node { margin-top: 2px; }
.iw-chain-children {
  position: relative;
  margin-left: 8px;
  padding-left: 16px;
  border-left: 1.5px solid var(--dsw-alias-border-l2, rgba(255, 255, 255, 0.14));
}
.iw-chain-children > .iw-chain-node::before {
  content: '';
  position: absolute;
  left: -16px;
  top: 0;
  width: 16px;
  height: 14px;
  border-left: 1.5px solid var(--dsw-alias-border-l2, rgba(255, 255, 255, 0.14));
  border-bottom: 1.5px solid var(--dsw-alias-border-l2, rgba(255, 255, 255, 0.14));
  border-bottom-left-radius: 9px;
  pointer-events: none;
}

.iw-chain-row {
  display: flex;
  align-items: center;
  gap: 8px;
  width: fit-content;
  max-width: 100%;
  overflow: hidden;
  padding: 5px 11px;
  border: 1px solid transparent;
  border-radius: 999px;
  background: var(--dsw-alias-bg-layer-2, rgba(255, 255, 255, 0.05));
  color: var(--dsw-alias-label-primary, #e6e8ec);
  font: inherit;
  font-size: 12.5px;
  text-align: left;
  cursor: pointer;
}
.iw-chain-row:hover {
  border-color: var(--dsw-alias-border-l2, rgba(255, 255, 255, 0.2));
  background: var(--dsw-alias-bg-layer-3, rgba(255, 255, 255, 0.09));
}
.iw-chain-row.root {
  border-color: rgba(122, 162, 255, 0.55);
  background: rgba(122, 162, 255, 0.14);
  font-weight: 600;
}
.iw-chain-dot {
  flex: none;
  width: 6px;
  height: 6px;
  border-radius: 50%;
  background: var(--dsw-alias-label-secondary, #8b93a1);
}
.iw-chain-row.root .iw-chain-dot { background: #7aa2ff; }
.iw-chain-name {
  flex: 0 1 auto;
  min-width: 0;
  font-family: ui-monospace, monospace;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.iw-chain-where {
  flex: 0 1 auto;
  min-width: 0;
  color: var(--dsw-alias-label-secondary, #8b93a1);
  font-size: 11px;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.iw-chain-site {
  flex: none;
  margin-left: 2px;
  color: var(--dsw-alias-label-tertiary, #6f7783);
  font-size: 11px;
  white-space: nowrap;
}
/* A branch that stopped because the caller is already on this path. */
.iw-chain-seen {
  margin-left: 6px;
  color: var(--dsw-alias-label-caption, #8b93a1);
  font-size: 10.5px;
}
.iw-chain-recursive {
  flex: none;
  padding: 0 7px;
  border-radius: 999px;
  background: rgba(240, 178, 107, 0.16);
  color: #f0b26b;
  font-size: 10.5px;
  white-space: nowrap;
}

/* 调用链思维导图：选中方法居中，左边 = 调用它的方法，右边 = 它调用的方法。 */
.iw-pop-chainmap { width: min(960px, 94vw); max-width: 94vw; }
.iw-pop-chainmap .iw-pop-body { max-height: min(68vh, 620px); overflow: auto; padding: 10px 16px 12px; }
.iw-cmap {
  --iw-cmap-line: color-mix(in srgb, var(--dsw-alias-brand-primary, #5b9dff) 42%, var(--dsw-alias-border-l2, #3a3f48));
  display: flex;
  flex-direction: column;
  gap: 10px;
}
.iw-cmap-grid {
  display: flex;
  flex-direction: column;
  gap: 8px;
  min-width: 0;
}
.iw-cmap-top {
  display: grid;
  grid-template-columns: minmax(0, 1fr) auto minmax(0, 1fr);
  column-gap: 16px;
  align-items: center;
}
.iw-cmap-stage {
  position: relative;
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 16px;
  width: max-content;
  min-width: 100%;
}
.iw-cmap-edges {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
  overflow: visible;
  color: var(--iw-cmap-line);
  pointer-events: none;
}
.iw-cmap-cap {
  min-width: 0;
  color: var(--dsw-alias-label-tertiary, #6f7783);
  font-size: 11px;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.iw-cmap-cap.left { text-align: right; }
.iw-cmap-cap.center { text-align: center; }
.iw-cmap-cap.right { text-align: left; }
.iw-cmap-count {
  margin-left: 5px;
  color: var(--dsw-alias-label-secondary, #98a0ad);
  font-variant-numeric: tabular-nums;
}
.iw-cmap-side {
  position: relative;
  display: flex;
  flex-direction: column;
  gap: 6px;
  min-width: 0;
}
.iw-cmap-side.left { align-items: flex-end; padding-right: 16px; }
.iw-cmap-side.right { align-items: flex-start; padding-left: 16px; }
.iw-cmap-branch {
  display: flex;
  flex-direction: row;
  align-items: center;
  gap: 16px;
  min-width: 0;
}
.iw-cmap-branch.left { flex-direction: row-reverse; }
.iw-cmap-row {
  display: flex;
  align-items: center;
  gap: 6px;
  min-width: 0;
}
.iw-cmap-row.left { justify-content: flex-end; }
.iw-cmap-children {
  position: relative;
  display: flex;
  flex-direction: column;
  gap: 6px;
  min-width: 0;
}
.iw-cmap-children.left { align-items: flex-end; padding-right: 16px; }
.iw-cmap-children.right { align-items: flex-start; padding-left: 16px; }
.iw-cmap-arrow {
  flex: none;
  box-sizing: border-box;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 20px;
  height: 20px;
  padding: 0;
  border: 1px solid var(--dsw-alias-border-l2, rgba(255, 255, 255, 0.14));
  border-radius: 50%;
  background: var(--dsw-alias-bg-layer-2, rgba(255, 255, 255, 0.05));
  color: var(--dsw-alias-label-secondary, #98a0ad);
  font: inherit;
  font-size: 12px;
  line-height: 1;
  cursor: pointer;
}
.iw-cmap-arrow:hover {
  border-color: var(--dsw-alias-border-l3, #4a505b);
  background: var(--dsw-alias-bg-layer-3, rgba(255, 255, 255, 0.09));
  color: var(--dsw-alias-label-primary, #e6e8ec);
}
.iw-cmap-arrow:focus-visible {
  outline: 2px solid var(--dsw-alias-brand-primary, #5b9dff);
  outline-offset: 1px;
}
.iw-cmap-arrow:disabled { opacity: 0.55; cursor: default; }
.iw-cmap-arrow.loading:disabled { opacity: 1; cursor: progress; }
.iw-cmap-spinner {
  display: block;
  box-sizing: border-box;
  width: 12px;
  height: 12px;
  border: 1.5px solid currentColor;
  border-right-color: transparent;
  border-radius: 50%;
  animation: iw-cmap-spin 0.75s linear infinite;
}
@keyframes iw-cmap-spin {
  to { transform: rotate(360deg); }
}
@media (prefers-reduced-motion: reduce) {
  .iw-cmap-spinner { animation: none; }
}
.iw-cmap-node {
  position: relative;
  box-sizing: border-box;
  display: inline-flex;
  align-items: center;
  gap: 6px;
  height: 30px;
  max-width: 100%;
  min-width: 0;
  margin: 0;
  padding: 0 12px;
  border: 1px solid var(--dsw-alias-border-l2, rgba(255, 255, 255, 0.14));
  border-radius: 999px;
  background: var(--dsw-alias-bg-layer-2, rgba(255, 255, 255, 0.05));
  color: var(--dsw-alias-label-primary, #e6e8ec);
  font: inherit;
  font-family: var(--iw-font-mono, ui-monospace, monospace);
  font-size: 12px;
  line-height: 1;
  text-align: left;
  white-space: nowrap;
  cursor: pointer;
}
.iw-cmap-side .iw-cmap-node:hover {
  border-color: var(--dsw-alias-border-l3, #4a505b);
  background: var(--dsw-alias-bg-layer-3, rgba(255, 255, 255, 0.09));
}
.iw-cmap-side .iw-cmap-node:focus-visible {
  outline: 2px solid var(--dsw-alias-brand-primary, #5b9dff);
  outline-offset: 1px;
}
.iw-cmap-text {
  display: block;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.iw-cmap-line {
  flex: none;
  color: var(--dsw-alias-label-tertiary, #6f7783);
  font-size: 11px;
  font-variant-numeric: tabular-nums;
}
.iw-cmap-side .iw-cmap-node:hover .iw-cmap-line {
  color: var(--dsw-alias-label-secondary, #98a0ad);
}
.iw-cmap-recursive {
  flex: none;
  color: var(--dsw-alias-label-secondary, #98a0ad);
  font-size: 11px;
}
.iw-cmap-root {
  position: relative;
  display: flex;
  align-items: center;
  justify-content: center;
}
.iw-cmap-current {
  height: 38px;
  padding: 0 18px;
  border: 1.5px solid color-mix(in srgb, var(--dsw-alias-brand-primary, #5b9dff) 58%, transparent);
  border-radius: 8px;
  background: color-mix(in srgb, var(--dsw-alias-brand-primary, #5b9dff) 24%, var(--dsw-alias-bg-layer-2, #2a2e35));
  font-size: 13px;
  font-weight: 600;
  cursor: default;
}
.iw-cmap-empty {
  min-width: 0;
  padding: 7px 0;
  color: var(--dsw-alias-label-tertiary, #6f7783);
  font-size: 11.5px;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.iw-cmap-empty.left { text-align: right; }
.iw-cmap-empty.right { text-align: left; }
.iw-cmap-child-none {
  position: relative;
  padding: 2px 0;
  color: var(--dsw-alias-label-tertiary, #6f7783);
  font-size: 11.5px;
  white-space: nowrap;
}
.iw-cmap-child-none.left { text-align: right; }
.iw-cmap-child-none.right { text-align: left; }
.iw-cmap-notes {
  color: var(--dsw-alias-label-tertiary, #6f7783);
  font-size: 11px;
  text-align: center;
}
.iw-cmap-missed {
  display: block;
  margin-top: 2px;
}
.iw-cmap-missed summary {
  display: inline-block;
  padding: 2px 6px;
  border-radius: var(--dsw-radius-sm);
  cursor: pointer;
  list-style-position: inside;
}
.iw-cmap-missed summary:hover {
  background: var(--dsw-alias-bg-layer-2, rgba(255, 255, 255, 0.05));
  color: var(--dsw-alias-label-primary, #e6e8ec);
}
.iw-cmap-missed summary:focus-visible {
  outline: 2px solid var(--dsw-alias-brand-primary, #5b9dff);
  outline-offset: 1px;
}
.iw-cmap-missed-list {
  display: flex;
  flex-direction: column;
  align-items: stretch;
  gap: 2px;
  max-height: 180px;
  margin-top: 4px;
  padding: 4px;
  overflow: auto;
  border: 1px solid var(--dsw-alias-border-l2, rgba(255, 255, 255, 0.14));
  border-radius: var(--dsw-radius-sm);
  background: var(--dsw-alias-bg-layer-2, rgba(255, 255, 255, 0.05));
  text-align: left;
}
.iw-cmap-missed-item {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  padding: 2px 6px;
  border: 0;
  border-radius: var(--dsw-radius-sm);
  background: transparent;
  color: var(--dsw-alias-label-secondary, #98a0ad);
  font: inherit;
  text-align: left;
  cursor: pointer;
}
.iw-cmap-missed-item:hover {
  background: var(--dsw-alias-bg-layer-3, rgba(255, 255, 255, 0.09));
  color: var(--dsw-alias-label-primary, #e6e8ec);
}
.iw-cmap-missed-item:focus-visible {
  outline: 2px solid var(--dsw-alias-brand-primary, #5b9dff);
  outline-offset: -1px;
}
.iw-cmap-missed-line {
  flex: none;
  color: var(--dsw-alias-label-tertiary, #6f7783);
  font-variant-numeric: tabular-nums;
}
.iw-cmap-loading { padding: 18px 8px; text-align: center; }

.iw-pop-section-head {
  position: sticky;
  top: -4px;
  padding: 4px 8px 3px;
  background: var(--dsw-alias-bg-overlay, #23262b);
  color: var(--dsw-alias-label-secondary, #98a0ad);
  font-size: 11px;
  letter-spacing: 0.04em;
  text-transform: uppercase;
}
.iw-usage {
  display: flex;
  align-items: center;
  gap: 10px;
  width: 100%;
  padding: 5px 8px;
  border: 0;
  border-radius: 6px;
  background: transparent;
  color: inherit;
  font: inherit;
  text-align: left;
  cursor: pointer;
}
.iw-usage:hover { background: var(--dsw-alias-bg-layer-2, #2a2e35); }
.iw-usage.def { color: var(--dsw-alias-brand-primary, #5b9dff); }
.iw-usage-uses {
  flex: 0 0 auto;
  padding: 0 4px;
  border-radius: 3px;
  background: var(--dsw-alias-bg-layer-3, rgba(127, 127, 127, .18));
  color: var(--dsw-alias-label-caption, #8b93a1);
  font-size: 10.5px;
}
.iw-usage-file {
  flex: 0 0 auto;
  min-width: 190px;
  color: var(--dsw-alias-label-secondary, #98a0ad);
  font-family: ui-monospace, monospace;
  font-size: 11.5px;
}
.iw-usage.def .iw-usage-file { color: inherit; }
.iw-usage-ln {
  flex: 0 0 auto;
  min-width: 30px;
  text-align: right;
  color: var(--dsw-alias-label-caption, #8b93a1);
  font-variant-numeric: tabular-nums;
  font-size: 11px;
}
.iw-usage-group-head {
  display: flex;
  align-items: center;
  gap: 5px;
  width: 100%;
  border: 0;
  border-radius: 4px;
  background: transparent;
  color: inherit;
  font: inherit;
  text-align: left;
  padding: 2px 6px;
  cursor: pointer;
}
.iw-usage-group-head:hover { background: var(--dsw-alias-bg-layer-2, rgba(127, 127, 127, .08)); }
.iw-usage-caret {
  flex: 0 0 auto;
  width: 14px;
  color: var(--dsw-alias-label-secondary, #98a0ad);
  font-size: 13px;
  line-height: 1;
}
/* 文件夹 / 类 / 方法各给一个图标，别只靠文字区分。 */
.iw-usage-icon {
  flex: 0 0 auto;
  display: inline-flex;
  width: 16px;
  height: 16px;
  align-items: center;
  justify-content: center;
}
.iw-usage-group-label {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  font-size: 12.5px;
}
.iw-usage-group-count {
  flex: 0 0 auto;
  margin-left: auto;
  color: var(--dsw-alias-label-caption, #8b93a1);
  font-size: 11px;
}
.iw-usage-group-module .iw-usage-group-label { font-weight: 600; }
.iw-usage-group-package .iw-usage-group-label { color: var(--dsw-alias-label-secondary, #98a0ad); }
.iw-usage-group-method .iw-usage-group-label {
  font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
  font-size: 12.5px;
}
.iw-usage-tree-row .iw-usage-text { flex: 1 1 auto; }
.iw-usage-text {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  font-family: ui-monospace, monospace;
  font-size: 12.5px;
  opacity: 0.9;
}
/* 被查的符号在片段里整词命中：加粗 + 品牌色底，调用点直接跳出来。 */
/* 被查的符号在片段里：只加粗 + 用正文主色，不铺底色（铺一块色反而脏）。 */
.iw-usage-hit {
  font-weight: 700;
  color: var(--dsw-alias-label-primary, #e6e8ec);
}
.iw-status {
  display: flex;
  align-items: center;
  gap: 12px;
  height: 26px;
  padding: 0 10px;
  flex: 0 0 auto;
  border-top: 1px solid var(--dsw-alias-border-l1, #2c3038);
  background: var(--dsw-specific-sidebar-fill, var(--dsw-alias-bg-layer-1, #212429));
  color: var(--dsw-alias-label-secondary, #98a0ad);
  font-size: 12px;
  white-space: nowrap;
  overflow: hidden;
}
.iw-status .iw-grow { flex: 1 1 auto; }
.iw-live {
  display: inline-block;
  width: 7px;
  height: 7px;
  border-radius: 50%;
  background: var(--dsw-alias-state-idle-primary, #6b7480);
  flex: 0 0 auto;
}
.iw-live.on {
  background: var(--dsw-alias-state-success-primary, #4fb477);
  box-shadow: 0 0 0 0 color-mix(in srgb, var(--dsw-alias-state-success-primary, #4fb477) 60%, transparent);
  animation: iw-pulse 2.4s ease-out infinite;
}
@keyframes iw-pulse {
  0% { box-shadow: 0 0 0 0 color-mix(in srgb, var(--dsw-alias-state-success-primary, #4fb477) 55%, transparent); }
  70% { box-shadow: 0 0 0 5px transparent; }
  100% { box-shadow: 0 0 0 0 transparent; }
}
.iw-empty {
  flex: 1 1 auto;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 6px;
  color: var(--dsw-alias-label-secondary, #98a0ad);
  font-size: 13.5px;
  padding: 24px;
  text-align: center;
}
.iw-empty .iw-empty-title { color: var(--dsw-alias-label-primary, #e6e8ec); font-size: 15px; font-weight: 600; }
/* Transient messages: one toast, top-centre, auto-dismissed by the store. */
.iw-toast-layer {
  position: absolute;
  top: 50px;
  left: 0;
  right: 0;
  z-index: 80;
  display: flex;
  justify-content: center;
  padding: 0 12px;
  pointer-events: none;
}
.iw-toast {
  --iw-toast-color: var(--dsw-alias-state-business-primary, #61aefe);
  display: flex;
  align-items: flex-start;
  gap: 8px;
  max-width: min(560px, calc(100% - 24px));
  padding: 9px 13px;
  border: 1px solid color-mix(in srgb, var(--iw-toast-color) 38%, transparent);
  border-radius: 8px;
  background: color-mix(in srgb, var(--iw-toast-color) 12%, var(--dsw-alias-bg-layer-1, #212429));
  box-shadow: var(--dsw-elevation-prominent, 0 10px 28px rgba(0, 0, 0, 0.32));
  color: var(--dsw-alias-label-primary, #e6e8ec);
  font-size: 13px;
  line-height: 1.45;
  pointer-events: auto;
  cursor: pointer;
  animation: iw-toast-in .18s ease-out;
}
.iw-toast--success { --iw-toast-color: var(--dsw-alias-state-success-primary, #5fb85f); }
.iw-toast--warning { --iw-toast-color: var(--dsw-alias-state-warning-primary, #d8a24a); }
.iw-toast--error { --iw-toast-color: var(--dsw-alias-state-error-primary, #e06c75); }
.iw-toast-icon {
  flex: 0 0 auto;
  width: 16px;
  height: 16px;
  margin-top: 1px;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  border-radius: 50%;
  background: color-mix(in srgb, var(--iw-toast-color) 22%, transparent);
  color: var(--iw-toast-color);
  font-size: 11px;
  font-weight: 700;
  line-height: 1;
}
.iw-toast-text { min-width: 0; word-break: break-word; }
@keyframes iw-toast-in {
  from { opacity: 0; transform: translateY(-6px) scale(.98); }
  to { opacity: 1; transform: translateY(0) scale(1); }
}

/* ---- LSP update notice (top-right, shell overlay) ---------------------- */
.iw-lsp-update-toast {
  position: fixed;
  top: calc(12px + env(safe-area-inset-top, 0px));
  right: 12px;
  z-index: 1200;
  display: flex;
  flex-direction: column;
  align-items: stretch;
  width: min(350px, calc(100vw - 24px));
  box-sizing: border-box;
  border: 1px solid color-mix(in srgb, var(--dsw-alias-brand-primary, #61aefe) 32%, var(--dsw-alias-border-l2, transparent));
  border-radius: 14px;
  background: var(--dsw-alias-bg-layer-2, #24262b);
  box-shadow: var(--dsw-elevation-prominent, 0 12px 30px rgba(0, 0, 0, 0.35));
  color: var(--dsw-alias-label-primary, #e6e8ec);
  font-family: var(--iw-font-mono, ui-monospace, SFMono-Regular, Menlo, monospace);
  font-size: var(--iw-font-size, 12.5px);
  -webkit-app-region: no-drag;
  animation: iw-toast-in .18s ease-out;
}
.iw-lsp-update-head { display: flex; align-items: flex-start; min-width: 0; }
.iw-lsp-update-open {
  display: flex;
  flex: 1 1 auto;
  align-items: flex-start;
  gap: 8px;
  min-width: 0;
  padding: 10px 8px 10px 10px;
  border: 0;
  border-radius: 12px 0 0 12px;
  background: transparent;
  color: inherit;
  font: inherit;
  text-align: left;
  cursor: pointer;
}
.iw-lsp-update-open:hover { background: color-mix(in srgb, var(--dsw-alias-bg-layer-3, #2d3036) 55%, transparent); }
.iw-lsp-update-open:focus-visible { outline: 2px solid var(--dsw-alias-brand-primary, #61aefe); outline-offset: -2px; }
.iw-lsp-update-icon {
  display: inline-flex;
  flex: none;
  align-items: center;
  justify-content: center;
  width: 26px;
  height: 26px;
  border-radius: 50%;
  background: color-mix(in srgb, var(--dsw-alias-brand-primary, #61aefe) 16%, transparent);
  color: var(--dsw-alias-brand-primary, #61aefe);
}
.iw-lsp-update-copy { display: flex; flex-direction: column; gap: 1px; min-width: 0; }
.iw-lsp-update-title { font-size: inherit; font-weight: 600; line-height: 1.45; }
.iw-lsp-update-body { font-size: inherit; line-height: 1.45; color: var(--dsw-alias-label-secondary, #aeb4bf); }
.iw-lsp-update-body.done { color: var(--dsw-alias-state-success-primary, #5fb85f); }
.iw-lsp-update-action {
  margin-top: 3px;
  color: var(--dsw-alias-brand-primary, #61aefe);
  font-size: inherit;
  line-height: 1.45;
}
.iw-lsp-update-foot {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 6px 8px;
  padding: 0 10px 9px;
}
.iw-lsp-update-status {
  flex: 1 1 100%;
  min-width: 0;
  color: var(--dsw-alias-label-secondary, #aeb4bf);
  font-size: inherit;
  line-height: 1.45;
  word-break: break-word;
}
.iw-lsp-update-status.failed { color: var(--dsw-alias-state-error-primary, #e06c75); }
.iw-lsp-update-actions { display: flex; align-items: center; gap: 6px; margin-left: auto; }
.iw-lsp-update-toast .iw-btn { height: 24px; padding: 0 8px; font-size: inherit; }
.iw-lsp-update-update {
  border-color: color-mix(in srgb, var(--dsw-alias-brand-primary, #61aefe) 46%, transparent);
  background: color-mix(in srgb, var(--dsw-alias-brand-primary, #61aefe) 15%, transparent);
  color: var(--dsw-alias-label-primary, #e6e8ec);
  font-weight: 600;
}
.iw-lsp-update-update:hover {
  background: color-mix(in srgb, var(--dsw-alias-brand-primary, #61aefe) 24%, transparent);
}
.iw-lsp-update-toast .iw-btn:disabled,
.iw-lsp-update-close:disabled { opacity: .5; cursor: default; }
.iw-lsp-update-close {
  display: inline-flex;
  flex: none;
  align-items: center;
  justify-content: center;
  width: 26px;
  height: 26px;
  margin: 6px 6px 0 0;
  padding: 0;
  border: 0;
  border-radius: 8px;
  background: transparent;
  color: var(--dsw-alias-label-secondary, #aeb4bf);
  cursor: pointer;
}
.iw-lsp-update-close:hover { background: var(--dsw-alias-bg-layer-3, #2d3036); color: var(--dsw-alias-label-primary, #e6e8ec); }
.iw-lsp-update-close:focus-visible { outline: 2px solid var(--dsw-alias-brand-primary, #61aefe); outline-offset: -2px; }
.iw-sr {
  position: absolute;
  width: 1px;
  height: 1px;
  overflow: hidden;
  clip: rect(0 0 0 0);
  white-space: nowrap;
}

/* ---- Search Everywhere -------------------------------------------------- */
.iw-palette-backdrop {
  position: absolute;
  inset: 0;
  z-index: 60;
  /* DSH's popovers ride on their own surface, so the backdrop stays clear. */
  background: transparent;
  display: flex;
  align-items: flex-start;
  justify-content: center;
  padding-top: 12vh;
}
.iw-palette {
  width: min(760px, 88vw);
  max-height: 62vh;
  display: flex;
  flex-direction: column;
  /* Same surface, stroke and elevation tokens as DSH's own menus. */
  background: var(--dsw-specific-menu, var(--dsw-alias-bg-layer-2, #23262b));
  backdrop-filter: var(--dsw-menu-backdrop-filter, none);
  border: 0.5px solid var(--dsw-alias-border-l1, rgba(255, 255, 255, 0.08));
  border-radius: var(--dsw-radius-lg, 12px);
  box-shadow: var(--dsw-elevation-prominent, 0 18px 48px rgba(0, 0, 0, 0.45));
  color: var(--dsw-alias-label-primary, inherit);
  overflow: hidden;
}
.iw-palette-input {
  border: 0;
  outline: none;
  padding: 9px 12px;
  font-family: var(--dsw-font-family, inherit);
  font-size: 13px;
  background: transparent;
  color: var(--dsw-alias-label-primary, inherit);
  border-bottom: 0.5px solid var(--dsw-alias-border-l1, rgba(255, 255, 255, 0.08));
}
.iw-palette-input::placeholder { color: var(--dsw-alias-label-tertiary, inherit); }
.iw-palette-tabs {
  display: flex;
  gap: 2px;
  padding: 4px;
  border-bottom: 0.5px solid var(--dsw-alias-border-l1, rgba(255, 255, 255, 0.08));
}
.iw-palette-tab {
  border: 0;
  background: transparent;
  color: var(--dsw-alias-label-secondary, inherit);
  font: inherit;
  font-size: 12px;
  padding: 4px 8px;
  border-radius: var(--dsw-radius-md, 8px);
  cursor: pointer;
}
.iw-palette-tab:hover { background: var(--dsw-alias-interactive-bg-hover, rgba(255, 255, 255, 0.06)); }
.iw-palette-tab.active {
  background: var(--dsw-alias-interactive-bg-hover, rgba(255, 255, 255, 0.08));
  color: var(--dsw-alias-label-primary, inherit);
}
.iw-palette-list { flex: 1 1 auto; overflow: auto; padding: 4px; }
.iw-palette-row {
  display: flex;
  align-items: baseline;
  gap: 8px;
  width: 100%;
  padding: 5px 7px;
  border: 0;
  border-radius: var(--dsw-radius-md, 8px);
  background: transparent;
  color: var(--dsw-alias-label-primary, inherit);
  font: inherit;
  font-size: 13px;
  line-height: 1.35;
  text-align: left;
  cursor: pointer;
}
.iw-palette-row.active { background: var(--dsw-alias-interactive-bg-hover, rgba(255, 255, 255, 0.08)); }
.iw-palette-kind {
  flex: 0 0 auto;
  font-size: 10px;
  line-height: 14px;
  padding: 1px 5px;
  border-radius: var(--dsw-radius-sm, 6px);
  background: var(--dsw-alias-bg-layer-2, rgba(255, 255, 255, 0.06));
  color: var(--dsw-alias-label-tertiary, inherit);
}
.iw-palette-label { flex: 0 0 auto; }
.iw-palette-detail {
  flex: 1 1 auto;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  color: var(--dsw-alias-label-tertiary, inherit);
  font-size: 11.5px;
}
.iw-palette-hint {
  padding: 6px 10px;
  border-top: 0.5px solid var(--dsw-alias-border-l1, rgba(255, 255, 255, 0.08));
  font-size: 11px;
  color: var(--dsw-alias-label-tertiary, inherit);
}

.iw-project-btn {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  border: 0;
  background: transparent;
  color: inherit;
  font: inherit;
  padding: 2px 6px;
  border-radius: 6px;
  cursor: pointer;
}
.iw-project-btn:hover { background: var(--dsw-alias-bg-layer-2, #2a2e35); }
/* 项目切换的倒三角与旁边的分支徽标保持同一套几何尺寸。 */
.iw-project-caret {
  flex: 0 0 auto;
  width: 0;
  height: 0;
  border-left: 4px solid transparent;
  border-right: 4px solid transparent;
  border-top: 5px solid currentColor;
  color: var(--dsw-alias-label-secondary, #98a0ad);
  transition: transform 120ms ease;
}
.iw-project-btn.open .iw-project-caret { transform: rotate(180deg); }
.iw-project-menu {
  position: absolute;
  top: calc(100% + 6px);
  left: 0;
  z-index: 40;
  min-width: 320px;
  max-height: 46vh;
  overflow: auto;
  padding: 4px;
  border-radius: 8px;
  border: 1px solid var(--dsw-alias-border, #34383f);
  background: var(--dsw-alias-bg-overlay, #23262b);
  box-shadow: 0 12px 32px rgba(0, 0, 0, 0.4);
}
.iw-project-row {
  display: flex;
  align-items: baseline;
  gap: 8px;
  width: 100%;
  padding: 5px 8px;
  border: 0;
  border-radius: 6px;
  background: transparent;
  color: var(--dsw-alias-label-primary, #e6e8ec);
  font: inherit;
  text-align: left;
  cursor: pointer;
  white-space: nowrap;
  overflow: hidden;
}
.iw-project-row:hover { background: var(--dsw-alias-bg-layer-2, #2a2e35); }
.iw-project-row.active { background: var(--dsw-alias-bg-layer-2, #2a2e35); }
.iw-project-row-title { flex: 0 0 auto; }
.iw-project-row-path {
  flex: 1 1 auto;
  overflow: hidden;
  text-overflow: ellipsis;
  font-size: 11px;
  color: var(--dsw-alias-label-secondary, #98a0ad);
}

.iw-history { display: inline-flex; align-items: center; gap: 2px; margin-left: 4px; }

/* Entry in the conversation header, left of the Session title. */
.iw-header-entry {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  height: 26px;
  padding: 0 8px;
  margin-right: 6px;
  border: 1px solid transparent;
  border-radius: 6px;
  background: transparent;
  color: var(--dsw-alias-label-secondary, #98a0ad);
  font: inherit;
  font-size: 12.5px;
  cursor: pointer;
  white-space: nowrap;
}
.iw-header-entry:hover {
  background: var(--dsw-alias-bg-layer-2, #2a2e35);
  color: var(--dsw-alias-label-primary, #e6e8ec);
  border-color: var(--dsw-alias-border-l1, #2c3038);
}
.iw-header-entry.active { color: var(--dsw-alias-label-primary, #e6e8ec); }


/* The Turn's changed files — mirroring the shipped deliverables card. */
.iw-turn {
  --iw-changes-fill: var(--dsw-alias-card-fill, transparent);
  --iw-changes-hover: var(--dsw-alias-card-fill-hover, rgba(255, 255, 255, 0.04));
  display: flex;
  flex-direction: column;
  min-width: 0;
  margin-top: 4px;
  overflow: hidden;
  border: 0.5px solid var(--dsw-alias-border-l2, rgba(255, 255, 255, 0.08));
  border-radius: var(--dsw-radius-lg, 10px);
  background: var(--dsw-alias-bg-layer-1, transparent);
  color: var(--dsw-alias-label-primary, inherit);
  max-width: 720px;
}
.iw-turn-head {
  display: flex;
  align-items: center;
  gap: 10px;
  box-sizing: border-box;
  width: 100%;
  min-width: 0;
  margin: 0;
  padding: 8px 10px;
  border: 0;
  background: var(--iw-changes-fill);
  color: inherit;
  font: inherit;
  text-align: left;
  cursor: pointer;
  transition: background-color 120ms ease;
}
.iw-turn-head:hover { background: var(--iw-changes-hover); }
.iw-turn-head:focus-visible {
  outline: none;
  box-shadow: inset 0 0 0 2px var(--dsw-focus-ring-color, var(--dsw-alias-state-business-primary, #4a7dff));
}
.iw-turn-tile {
  display: grid;
  flex: none;
  place-items: center;
  box-sizing: border-box;
  width: 40px;
  height: 40px;
  border: 0.5px solid var(--dsw-alias-border-l1, rgba(255, 255, 255, 0.06));
  border-radius: 10px;
  background: var(--dsw-alias-card-tile-fill, transparent);
  color: var(--dsw-alias-label-secondary, inherit);
}
.iw-turn-titles { display: flex; flex: 1; flex-direction: column; min-width: 0; }
.iw-turn-title {
  overflow: hidden;
  font-size: 13px;
  font-weight: 500;
  line-height: 20px;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.iw-turn-stat {
  display: inline-flex;
  gap: 6px;
  flex: none;
  font-family: var(--ds-font-family-code, ui-monospace, monospace);
  font-size: 10px;
  line-height: 16px;
  color: var(--dsw-alias-label-tertiary, inherit);
}
.iw-turn-add { color: var(--dsw-alias-state-success-primary, #3fa55a); }
.iw-turn-del { color: var(--dsw-alias-state-error-primary, #c95c5c); }
.iw-turn-rows { display: flex; flex-direction: column; border-top: 0.5px solid var(--dsw-alias-border-l2, rgba(255, 255, 255, 0.08)); }
.iw-turn-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  box-sizing: border-box;
  width: 100%;
  min-width: 0;
  min-height: 24px;
  margin: 0;
  padding: 7px 18px 7px 14px;
  border: 0;
  background: transparent;
  color: var(--dsw-alias-label-tertiary, inherit);
  font-family: var(--ds-font-family-code, ui-monospace, monospace);
  font-size: 11px;
  line-height: 18px;
  text-align: left;
  cursor: pointer;
}
.iw-turn-row:hover { background: var(--dsw-alias-interactive-bg-hover, rgba(255, 255, 255, 0.05)); }
.iw-turn-row:focus-visible {
  outline: none;
  box-shadow: inset 0 0 0 2px var(--dsw-focus-ring-color, var(--dsw-alias-state-business-primary, #4a7dff));
}
.iw-turn-row.busy { cursor: progress; }
.iw-turn-path {
  min-width: 0;
  overflow: hidden;
  font-family: var(--dsw-font-family, inherit);
  font-size: 12px;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.iw-turn-counts { display: inline-flex; flex: none; gap: 6px; white-space: nowrap; }
.iw-turn-fold {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  box-sizing: border-box;
  width: 100%;
  margin: 0;
  padding: 10px 18px 10px 14px;
  border: 0;
  background: transparent;
  color: var(--dsw-alias-label-tertiary, inherit);
  font: inherit;
  font-size: 12px;
  line-height: 18px;
  text-align: left;
  cursor: pointer;
}
.iw-turn-fold:hover { background: var(--dsw-alias-interactive-bg-hover, rgba(255, 255, 255, 0.05)); }


/* Mouse-gesture settings, kept in its own General-settings row. */
.iw-gesture-item {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  padding: 6px 0;
  width: 100%;
}
.iw-gesture-item-text { display: flex; flex-direction: column; gap: 3px; min-width: 0; }
.iw-gesture-item-title { font-size: 13px; color: var(--dsw-alias-label-primary, inherit); }
.iw-gesture-item-hint { font-size: 11.5px; color: var(--dsw-alias-label-tertiary, inherit); }
.iw-gesture-btn {
  padding: 4px 12px;
  border: 0.5px solid var(--dsw-alias-border-l2, rgba(255, 255, 255, 0.1));
  border-radius: var(--dsw-radius-md, 8px);
  background: var(--dsw-alias-card-fill, transparent);
  color: var(--dsw-alias-label-primary, inherit);
  font: inherit;
  font-size: 12px;
  cursor: pointer;
  white-space: nowrap;
}
.iw-gesture-btn:hover { background: var(--dsw-alias-card-fill-hover, rgba(255, 255, 255, 0.06)); }
.iw-gesture-panel {
  margin: 2px 0 10px;
  padding: 10px 12px;
  border: 0.5px solid var(--dsw-alias-border-l2, rgba(255, 255, 255, 0.1));
  border-radius: var(--dsw-radius-md, 8px);
  background: var(--dsw-alias-bg-layer-1, transparent);
}
.iw-gesture-hint { margin: 0 0 8px; font-size: 11.5px; color: var(--dsw-alias-label-tertiary, inherit); }
.iw-gesture-issue { margin-bottom: 8px; font-size: 12px; color: var(--dsw-alias-state-error-primary, #c95c5c); }
.iw-gesture-rows { display: flex; flex-direction: column; }
.iw-gesture-select {
  height: 24px;
  padding: 0 6px;
  border: 1px solid var(--dsw-alias-border-l2, rgba(255, 255, 255, 0.12));
  border-radius: 6px;
  background: var(--dsw-alias-bg-layer-2, #2a2e35);
  color: var(--dsw-alias-label-primary, #e6e8ec);
  font: inherit;
  font-size: 12px;
  cursor: pointer;
}
.iw-gesture-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  padding: 6px 0;
  border-top: 0.5px solid var(--dsw-alias-border-l1, rgba(255, 255, 255, 0.06));
}
.iw-gesture-row:first-child { border-top: 0; }
.iw-gesture-label { font-size: 12.5px; color: var(--dsw-alias-label-primary, inherit); }
.iw-gesture-right { display: inline-flex; align-items: center; gap: 6px; }
.iw-gesture-keys {
  min-width: 72px;
  padding: 2px 8px;
  border-radius: var(--dsw-radius-sm, 6px);
  background: var(--dsw-alias-bg-base, rgba(255, 255, 255, 0.04));
  color: var(--dsw-alias-label-secondary, inherit);
  font-family: var(--ds-font-family-code, ui-monospace, monospace);
  font-size: 11.5px;
  text-align: center;
}
.iw-gesture-keys.readonly { opacity: 0.75; }
.iw-gesture-keys.recording { color: var(--dsw-alias-state-warning-primary, #d9a13b); }
.iw-gesture-chips { display: inline-flex; gap: 6px; }
.iw-gesture-chip {
  white-space: nowrap;
  padding: 3px 10px;
  border: 0.5px solid var(--dsw-alias-border-l2, rgba(255, 255, 255, 0.1));
  border-radius: var(--dsw-radius-sm, 6px);
  background: transparent;
  color: var(--dsw-alias-label-secondary, inherit);
  font: inherit;
  font-size: 11.5px;
  cursor: pointer;
}
.iw-gesture-chip:hover:not(:disabled) { background: var(--dsw-alias-interactive-bg-hover, rgba(255, 255, 255, 0.05)); }
.iw-gesture-chip.active {
  border-color: var(--dsw-alias-state-business-primary, #4a7dff);
  color: var(--dsw-alias-state-business-primary, #4a7dff);
}
.iw-gesture-chip.taken { opacity: 0.35; cursor: not-allowed; }

.iw-turn-shell .iw-turn-shell-row {
  padding: 8px 14px;
  font-size: 12px;
  line-height: 18px;
  color: var(--dsw-alias-label-tertiary, inherit);
}

.iw-turn-status {
  flex: none;
  font-family: var(--ds-font-family-code, ui-monospace, monospace);
  font-size: 10px;
  line-height: 14px;
  min-width: 12px;
  text-align: center;
  border-radius: var(--dsw-radius-sm, 4px);
  color: var(--dsw-alias-label-tertiary, inherit);
}
.iw-turn-status.s-m { color: var(--dsw-alias-state-warning-primary, #d9a13b); }
.iw-turn-status.s-a { color: var(--dsw-alias-state-success-primary, #3fa55a); }
.iw-turn-status.s-d { color: var(--dsw-alias-state-error-primary, #c95c5c); }
.iw-turn-status.s-\? { color: var(--dsw-alias-label-tertiary, inherit); }

/* Floating quick-ask card (Doubao-style): over the workspace, above other panes. */
.iw-float {
  position: fixed;
  z-index: 60;
  cursor: default;
  box-sizing: border-box;
  /* The card is a fixed box: its body scrolls and nothing may paint outside. */
  overflow: hidden;
  display: flex;
  flex-direction: column;
  gap: 6px;
  padding: 10px 12px 12px;
  border: 0.5px solid var(--dsw-alias-border-l2, rgba(255, 255, 255, 0.12));
  border-radius: var(--dsw-radius-lg, 12px);
  background: var(--dsw-alias-bg-layer-1, rgba(30, 32, 36, 0.96));
  box-shadow: var(--dsw-elevation-prominent, 0 12px 32px rgba(0, 0, 0, 0.35));
  color: var(--dsw-alias-label-primary, inherit);
  font-family: inherit;
}
/* Every child measures like the card, or a 100%-wide textarea with its own
   padding pokes through the right border (rounded on one side, square on the other). */
.iw-float, .iw-float *, .iw-float *::before, .iw-float *::after { box-sizing: border-box; }
.iw-float-head {
  position: relative;
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 6px;
  min-height: 24px;
  cursor: grab;
  user-select: none;
  touch-action: none;
}
/* 左右两簇贴边，标题才能在整个表头里居中（而不是在剩余空隙里居中）。 */
.iw-float-head > .iw-float-dot { position: absolute; left: 0; }
.iw-float-head-right {
  position: absolute;
  right: 0;
  display: flex;
  align-items: center;
  gap: 2px;
}
.iw-float-head:active { cursor: grabbing; }
.iw-float-collapsed {
  padding: 4px;
  border: 0;
  background: transparent;
  box-shadow: none;
  min-height: 0;
  /* The hover list floats above the ball, outside this 52px box. */
  overflow: visible;
}
.iw-float-collapsed .iw-float-ball-btn { flex: 0 0 auto; }
.iw-float-dockwrap { position: relative; width: 44px; height: 44px; }
/* Coloured window bubbles fan out from the ball's upper-left arc. The radial
   stays mounted: open/closed is a class, so the spring transition runs both
   ways instead of the menu popping in and out of the DOM. */
.iw-float-radial {
  position: absolute;
  inset: 0;
  z-index: 70;
  pointer-events: none;
}
.iw-float-dock-catch {
  position: absolute;
  left: 50%;
  top: 50%;
  width: 152px;
  height: 152px;
  transform: translate(-50%, -50%);
  border-radius: 50%;
  pointer-events: none;
}
.iw-float-radial.open .iw-float-dock-catch { pointer-events: auto; }
.iw-float-dock-tile {
  position: absolute;
  left: 7px;
  top: 7px;
  width: 30px;
  height: 30px;
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 0;
  border: 1px solid color-mix(in srgb, var(--dsw-alias-brand-primary, #5b9dff) 46%, var(--dsw-alias-border-l2, rgba(255, 255, 255, 0.14)));
  border-radius: 50%;
  background:
    radial-gradient(circle at 50% 28%, color-mix(in srgb, var(--dsw-alias-brand-primary, #5b9dff) 18%, transparent), transparent 70%),
    var(--dsw-alias-bg-layer-2, #2c2c2e);
  box-shadow:
    0 4px 12px rgba(0, 0, 0, 0.28),
    0 0 14px color-mix(in srgb, var(--dsw-alias-brand-primary, #5b9dff) 22%, transparent);
  color: color-mix(in srgb, var(--dsw-alias-brand-primary, #5b9dff) 72%, var(--dsw-alias-label-primary, #e6e8ec));
  font: inherit;
  font-size: 19px;
  font-weight: 500;
  line-height: 1;
  cursor: pointer;
  opacity: 0;
  pointer-events: none;
  transform: translate(0, 0) scale(.35) rotate(-24deg);
  transition:
    transform .46s cubic-bezier(.18, 1.12, .32, 1),
    opacity .18s ease;
  transition-delay: calc((3 - var(--iw-dock-i, 0)) * 22ms);
}
.iw-float-radial.open .iw-float-dock-tile {
  opacity: 1;
  pointer-events: auto;
  transform: translate(var(--iw-dock-x, 0), var(--iw-dock-y, 0)) scale(1) rotate(0);
  transition-delay: calc(var(--iw-dock-i, 0) * 48ms);
}
.iw-float-radial.open .iw-float-dock-tile:hover {
  transform: translate(var(--iw-dock-x, 0), var(--iw-dock-y, 0)) scale(1.09);
  filter: brightness(1.06);
}
.iw-float-dock-tile.empty {
  background: color-mix(in srgb, var(--dsw-alias-brand-primary, #5b9dff) 8%, var(--dsw-alias-bg-layer-2, #2c2c2e));
  border-color: color-mix(in srgb, var(--dsw-alias-brand-primary, #5b9dff) 22%, var(--dsw-alias-border-l2, rgba(255, 255, 255, 0.14)));
  box-shadow:
    0 4px 10px rgba(0, 0, 0, 0.22),
    0 0 10px color-mix(in srgb, var(--dsw-alias-brand-primary, #5b9dff) 10%, transparent);
  color: color-mix(in srgb, var(--dsw-alias-brand-primary, #5b9dff) 48%, var(--dsw-alias-label-secondary, #98a0ad));
  font-size: 17px;
  cursor: default;
}
.iw-float-radial.open .iw-float-dock-tile.empty { opacity: .68; }
.iw-float-radial.open .iw-float-dock-tile:disabled {
  opacity: .36;
  cursor: not-allowed;
  filter: grayscale(.5);
  box-shadow: none;
}
.iw-float-radial.open .iw-float-dock-tile:disabled:hover {
  transform: translate(var(--iw-dock-x, 0), var(--iw-dock-y, 0)) scale(1);
  filter: grayscale(.5);
}
.iw-float-dock-on {
  position: absolute;
  right: 1px;
  bottom: 1px;
  width: 7px;
  height: 7px;
  border-radius: 50%;
  background: #fff;
  box-shadow: 0 0 0 1.5px var(--dsw-alias-brand-primary, #5b9dff);
}
.iw-float-dock-key {
  position: absolute;
  left: 50%;
  bottom: calc(100% + 3px);
  transform: translateX(-50%);
  padding: 1px 4px;
  border: 1px solid var(--dsw-alias-border-l2, rgba(255, 255, 255, 0.14));
  border-radius: 4px;
  background: var(--dsw-alias-bg-overlay, rgba(30, 32, 36, 0.98));
  color: var(--dsw-alias-label-secondary, #98a0ad);
  font-size: 8.5px;
  line-height: 1.25;
  white-space: nowrap;
  pointer-events: none;
  opacity: 0;
  transition: opacity .16s ease;
}
.iw-float-radial.open .iw-float-dock-key { opacity: .9; }
.iw-float-ball-btn { position: relative; z-index: 71; transition: background .2s ease, color .2s ease, border-color .2s ease; }
.iw-float-ball-btn.open {
  background: var(--dsw-alias-bg-layer-3, #404040);
  border-color: var(--dsw-alias-border-l2, rgba(255, 255, 255, 0.14));
  color: var(--dsw-alias-label-primary, #e6e8ec);
  box-shadow: 0 10px 24px rgba(0, 0, 0, 0.32);
}
.iw-float-ball-x { font-size: 25px; line-height: 1; font-weight: 400; }
.iw-float-chip {
  max-width: 168px;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  padding: 2px 7px;
  border: 0.5px solid var(--dsw-alias-border-l2, rgba(255, 255, 255, 0.14));
  border-radius: 999px;
  background: transparent;
  color: var(--dsw-alias-label-secondary, inherit);
  font: inherit;
  font-size: 12px;
  cursor: pointer;
}
.iw-float-chip:hover { background: var(--dsw-alias-card-fill-hover, rgba(255, 255, 255, 0.08)); }
/* The command and mention lists sit above the composer, the way the
   conversation's own popup does: one row per candidate, description right. */
/* Tool steps and the running line, measured like the conversation's own. */
.iw-float-step { display: flex; gap: 6px; padding: 2px 0; }
.iw-float-step-icon,
.iw-float-thinking-icon {
  flex: 0 0 auto;
  display: inline-flex;
  align-items: center;
  height: 22px;
  color: var(--dsw-alias-label-tertiary, #81858c);
}
.iw-float-step-text {
  font-size: 14px;
  line-height: 22px;
  color: var(--dsw-alias-label-secondary, #61666b);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.iw-float-step.live .iw-float-step-text { color: var(--dsw-alias-label-primary, #1a1a1a); }
/* The live Tool line is pinned under the scroll box, not part of the
   transcript: it truncates instead of widening the card. */
.iw-float-live .iw-float-step-text { min-width: 0; }

/* Folded rows: reasoning, context injections, finished Tool batches and every
   other log event — one line each, opened on demand. Without this the card
   showed the tool's name and nothing else. */
.iw-float-fold { display: flex; flex-direction: column; }
.iw-float-fold-head {
  display: flex;
  align-items: center;
  gap: 6px;
  width: 100%;
  padding: 2px 0;
  border: none;
  background: transparent;
  color: var(--dsw-alias-label-secondary, #61666b);
  font: inherit;
  font-size: 14px;
  line-height: 22px;
  text-align: left;
  cursor: pointer;
}
.iw-float-fold-head:hover { color: var(--dsw-alias-label-primary, #1a1a1a); }
.iw-float-fold-icon,
.iw-float-fold-chevron {
  flex: 0 0 auto;
  display: inline-flex;
  align-items: center;
  color: var(--dsw-alias-label-tertiary, #81858c);
}
.iw-float-fold-label { flex: 0 0 auto; }
.iw-float-fold-reasoning .iw-float-fold-label { color: var(--dsw-alias-label-tertiary, #81858c); }
.iw-float-fold-preview {
  flex: 1 1 auto;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  color: var(--dsw-alias-label-tertiary, #81858c);
}
.iw-float-fold-chevron { transition: transform 120ms ease; }
.iw-float-fold.open .iw-float-fold-chevron { transform: rotate(180deg); }
.iw-float-fold-body { margin: 2px 0 6px 21px; }
.iw-float-fold-pre {
  margin: 0;
  padding: 8px 10px;
  border-radius: 8px;
  background: var(--dsw-alias-bg-layer-2, rgba(127, 127, 127, 0.08));
  color: var(--dsw-alias-label-secondary, #61666b);
  font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
  font-size: 11.5px;
  line-height: 19px;
  white-space: pre-wrap;
  word-break: break-word;
  max-height: 240px;
  overflow: auto;
}
.iw-float-thinking { display: flex; gap: 6px; padding: 2px 0; }
.iw-float-thinking-text { font-size: 14px; line-height: 22px; color: var(--dsw-alias-label-secondary, #61666b); }

/* The queue strip: messages waiting for the next turn, above the composer the
   way the conversation docks its own. */
.iw-float-queue {
  flex: 0 0 auto;
  margin: 0 12px 8px;
  border: 0.5px solid var(--dsw-alias-border-l1, rgba(0, 0, 0, 0.1));
  border-radius: 10px;
  background: var(--dsw-alias-bg-layer-1, #fff);
  overflow: hidden;
}
.iw-float-queue-head {
  display: flex;
  align-items: center;
  gap: 6px;
  width: 100%;
  padding: 7px 10px;
  border: none;
  background: transparent;
  color: var(--dsw-alias-label-secondary, #61666b);
  font: inherit;
  font-size: 13px;
  text-align: left;
  cursor: pointer;
}
.iw-float-queue-head:hover { background: var(--dsw-alias-card-fill-hover, rgba(127, 127, 127, 0.08)); }
.iw-float-queue-icon,
.iw-float-queue-chevron { display: inline-flex; align-items: center; flex: 0 0 auto; color: var(--dsw-alias-label-tertiary, #81858c); }
.iw-float-queue-chevron { margin-left: 2px; transition: transform 120ms ease; }
.iw-float-queue-chevron.on { transform: rotate(180deg); }
.iw-float-queue-count { flex: 1 1 auto; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.iw-float-queue-list { display: flex; flex-direction: column; max-height: 120px; overflow-y: auto; }
.iw-float-queue-row {
  display: flex;
  align-items: center;
  gap: 6px;
  min-height: 32px;
  padding: 4px 10px;
  border-top: 0.5px solid var(--dsw-alias-border-l1, rgba(0, 0, 0, 0.1));
}
.iw-float-queue-row.sending { opacity: 0.7; }
.iw-float-queue-text {
  flex: 1 1 auto;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  font-size: 13px;
  line-height: 20px;
  color: var(--dsw-alias-label-primary, #1a1a1a);
}
.iw-float-queue-sending { flex: 0 0 auto; font-size: 12px; color: var(--dsw-alias-label-tertiary, #81858c); }
/* A queued message can be a picture or a file, not just text: show it. */
.iw-float-queue-media { display: flex; align-items: center; gap: 4px; flex: 0 0 auto; }
.iw-float-queue-thumb {
  display: block;
  width: 26px;
  height: 26px;
  border-radius: 6px;
  object-fit: cover;
  cursor: zoom-in;
}
.iw-float-queue-thumb-wait { background: var(--dsw-alias-bg-layer-3, rgba(127, 127, 127, 0.16)); }
.iw-float-queue-file {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  max-width: 150px;
  color: var(--dsw-alias-label-secondary, #61666b);
  font-size: 12px;
}
.iw-float-queue-file-icon { display: inline-flex; align-items: center; flex: 0 0 auto; }
.iw-float-queue-file-name { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.iw-float-queue-actions { display: flex; align-items: center; gap: 2px; flex: 0 0 auto; }
.iw-float-queue-action {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 22px;
  height: 22px;
  padding: 0;
  border: none;
  border-radius: 6px;
  background: transparent;
  color: var(--dsw-alias-label-tertiary, #81858c);
  cursor: pointer;
}
.iw-float-queue-action:hover:not(:disabled) {
  background: var(--dsw-alias-card-fill-hover, rgba(127, 127, 127, 0.08));
  color: var(--dsw-alias-label-primary, #1a1a1a);
}
.iw-float-queue-action:disabled { opacity: 0.4; cursor: default; }
.iw-float-queue-input {
  flex: 1 1 auto;
  min-width: 0;
  padding: 3px 8px;
  border: 0.5px solid var(--dsw-alias-border-l2, rgba(0, 0, 0, 0.16));
  border-radius: 6px;
  background: var(--dsw-alias-bg-layer-2, rgba(127, 127, 127, 0.06));
  color: var(--dsw-alias-label-primary, #1a1a1a);
  font: inherit;
  font-size: 13px;
}
.iw-float-queue-input:focus { outline: none; border-color: var(--dsw-alias-label-accent, #4d6bfe); }

/* While the Session works, the card says what it is doing and for how long. */
.iw-float-running {
  display: flex;
  flex-direction: column;
  gap: 4px;
  padding: 8px 10px;
  margin-top: 4px;
  border-radius: 10px;
  background: var(--dsw-alias-bg-layer-2, rgba(127, 127, 127, 0.08));
}
.iw-float-running-head { display: flex; align-items: center; gap: 6px; }
.iw-float-running-dot {
  width: 6px;
  height: 6px;
  border-radius: 50%;
  background: var(--dsw-alias-label-accent, #4d6bfe);
  animation: iw-float-pulse 1.2s ease-in-out infinite;
}
@keyframes iw-float-pulse {
  0%, 100% { opacity: 0.35; }
  50% { opacity: 1; }
}
.iw-float-running-text { font-size: 13px; line-height: 20px; color: var(--dsw-alias-label-secondary, #61666b); }
.iw-float-running-detail {
  font-size: 12.5px;
  line-height: 18px;
  color: var(--dsw-alias-label-tertiary, #81858c);
  font-family: var(--dsw-font-mono, ui-monospace, SFMono-Regular, Menlo, monospace);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.iw-float-running-step { display: flex; align-items: baseline; gap: 6px; }
.iw-float-running-step-text {
  font-size: 13px;
  line-height: 20px;
  color: var(--dsw-alias-label-secondary, #61666b);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
/* The composer dropdown, measured off DSH's own menu: 4px padding, 34px rows,
   a 14px glyph seat, the alias beside the title and the description flushed
   right. */
.iw-float-suggest {
  position: absolute;
  left: 0;
  right: 0;
  bottom: calc(100% + 4px);
  z-index: 20;
  max-height: 240px;
  overflow-y: auto;
  padding: 4px;
  border: 0.5px solid var(--dsw-alias-border-l2, rgba(0, 0, 0, 0.08));
  border-radius: var(--dsw-radius-lg, 12px);
  /* --dsw-specific-menu is translucent (#fcfdfeb3) because DSH blurs what is
     behind it; the card has no backdrop filter, so on its own the menu would
     let the code show through. Opaque layer + border instead. */
  background: var(--dsw-alias-bg-layer-1, #fff);
  box-shadow: var(--dsw-elevation-prominent, 0 10px 24px rgba(0, 0, 0, 0.18));
}
.iw-float-suggest-item {
  display: flex;
  align-items: center;
  gap: 6px;
  width: 100%;
  min-height: 34px;
  padding: 6px 8px;
  border: 0;
  border-radius: var(--dsw-radius-md, 8px);
  background: transparent;
  color: var(--dsw-alias-label-primary, inherit);
  font: inherit;
  font-size: 13px;
  line-height: 20px;
  text-align: left;
  cursor: pointer;
}
.iw-float-suggest-item.on { background: var(--dsw-alias-interactive-bg-hover, rgba(127, 127, 127, 0.12)); }
.iw-float-suggest-icon {
  flex: none;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 14px;
  height: 14px;
  color: var(--dsw-alias-menu-icon, var(--dsw-alias-label-tertiary, #81858c));
}
.iw-float-suggest-section {
  min-height: 23px;
  padding: 5px 8px 2px;
  font-size: 11px;
  font-weight: 500;
  line-height: 16px;
  color: var(--dsw-alias-label-tertiary, #81858c);
}
.iw-float-suggest-section:not(:first-child) { margin-top: 3px; }
.iw-float-suggest-name {
  flex: none;
  max-width: 40%;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.iw-float-suggest-alias {
  flex: none;
  max-width: 20%;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  font-size: 12px;
  line-height: 18px;
  color: var(--dsw-alias-label-tertiary, #81858c);
}
.iw-float-suggest-desc {
  flex: 1;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  text-align: right;
  font-size: 12px;
  line-height: 18px;
  color: var(--dsw-alias-label-tertiary, #81858c);
}
.iw-float-suggest-trailing {
  flex: none;
  display: inline-flex;
  align-items: center;
  gap: 3px;
  margin-left: auto;
}
.iw-float-suggest-key {
  padding: 0 4px;
  border-radius: var(--dsw-radius-xs, 4px);
  background: var(--dsw-alias-interactive-bg-hover, rgba(127, 127, 127, 0.12));
  color: var(--dsw-alias-label-caption, var(--dsw-alias-label-tertiary, #81858c));
  font-size: 10px;
  line-height: 16px;
}
/* A popup belongs to its trigger: the card used to lay menus out in its own
   column, so a menu opened at the top of the card, far from the chip. The
   coordinates are measured per open; this only takes the menu out of the flow. */
.iw-float-menu {
  position: absolute;
  z-index: 24;
}
/* A menu row must keep its name on one line: the card is narrow, the model
   names are not. */
.iw-float-menu-label { white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }

.iw-float-menu {
  display: flex;
  flex-direction: column;
  gap: 2px;
  min-width: 200px;
  max-height: 260px;
  overflow-y: auto;
  padding: 5px;
  border: 0.5px solid var(--dsw-alias-border-l2, rgba(255, 255, 255, 0.14));
  border-radius: 8px;
  background: var(--dsw-alias-bg-layer-1, #fff);
}
.iw-float-menu-item {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  min-height: 30px;
  font-size: 13px;
  padding: 6px 8px;
  border: 0;
  border-radius: var(--dsw-radius-md, 8px);
  background: transparent;
  color: var(--dsw-alias-label-primary, inherit);
  font: inherit;
  font-size: 13px;
  line-height: 1.35;
  text-align: left;
  cursor: pointer;
}
.iw-float-menu-item:hover { background: var(--dsw-alias-card-fill-hover, rgba(255, 255, 255, 0.08)); }
/* The current entry reads as a selected row, the way DSH's own menus do. */
.iw-float-menu-item.on { background: var(--dsw-alias-interactive-bg-hover, rgba(127, 127, 127, 0.12)); }
.iw-float-menu-group { font-size: 12px; color: var(--dsw-alias-label-tertiary, inherit); white-space: nowrap; }
.iw-float-menu-empty { padding: 8px 10px; font-size: 14px; color: var(--dsw-alias-label-tertiary, inherit); }
/* Markdown tables: full width, scrolls sideways only when it must. */
/* Same table as the conversation's: hairline rows, no grid, 13px text. */
.iw-float-md-tablewrap { overflow-x: auto; margin: 8px 0; }
.iw-float-md-table {
  border-collapse: collapse;
  width: 100%;
  max-width: 100%;
  font-size: 13px;
  line-height: 22px;
}
.iw-float-md-table th,
.iw-float-md-table td {
  border: 0;
  border-bottom: 1px solid var(--dsw-alias-border-l1, rgba(127, 127, 127, 0.22));
  padding: 10px 16px 10px 0;
  vertical-align: top;
  text-align: left;
  font-weight: 400;
}
.iw-float-md-table th { font-weight: 500; }
.iw-float-md-table tr:last-child td { border-bottom: 0; }
.iw-float-md-left { text-align: left; }
.iw-float-md-center { text-align: center; }
.iw-float-md-right { text-align: right; }
/* Task list rows and nested indents. */
.iw-float-md-task { list-style: none; display: flex; gap: 5px; align-items: baseline; }
.iw-float-md-check { color: var(--dsw-alias-label-secondary, inherit); }
.iw-float-md-done { opacity: 0.72; }
.iw-float-md-done .iw-float-md-check { color: var(--dsw-alias-state-success-primary, #3fa55a); }
.iw-float-pic-wait {
  width: 96px;
  height: 72px;
  border-radius: 6px;
  background: var(--dsw-alias-fill-l2, rgba(255, 255, 255, 0.06));
}
/* Images inside a message: a row of thumbnails, click nothing, just look. */
.iw-float-pics { display: flex; flex-wrap: wrap; gap: 4px; margin-top: 4px; }
.iw-float-pic {
  cursor: copy;
  max-width: 132px;
  max-height: 132px;
  border-radius: 6px;
  border: 0.5px solid var(--dsw-alias-border-l2, rgba(255, 255, 255, 0.16));
  object-fit: contain;
  background: rgba(0, 0, 0, 0.2);
}
/* Reference and image chips: the composer's own idea, in the card's scale. */
.iw-float-chips {
  display: flex;
  flex-wrap: wrap;
  gap: 4px;
  align-items: center;
}
.iw-float-chip-ref {
  display: inline-flex;
  align-items: center;
  gap: 2px;
  max-width: 100%;
  padding: 1px 2px 1px 7px;
  border-radius: 6px;
  background: var(--dsw-alias-blue-tint, rgba(64, 128, 255, 0.18));
  border: 0.5px solid var(--dsw-alias-blue-border, rgba(96, 150, 255, 0.55));
  color: var(--dsw-alias-label-link, #6ea8ff);
  font-size: 12px;
  line-height: 17px;
}
.iw-float-chip-ref-text {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  max-width: 260px;
}
.iw-float-chip-image {
  position: relative;
  display: inline-flex;
  border-radius: 6px;
  overflow: hidden;
  border: 0.5px solid var(--dsw-alias-border-l2, rgba(255, 255, 255, 0.16));
}
.iw-float-chip-image img { width: 40px; height: 40px; object-fit: cover; display: block; }
.iw-float-chip-x {
  border: 0;
  background: transparent;
  color: inherit;
  font: inherit;
  font-size: 11px;
  line-height: 14px;
  padding: 0 4px;
  cursor: pointer;
  opacity: 0.75;
}
.iw-float-chip-x:hover { opacity: 1; }
.iw-float-chip-image .iw-float-chip-x {
  position: absolute;
  top: 0;
  right: 0;
  padding: 0 3px;
  border-radius: 0 0 0 6px;
  background: rgba(0, 0, 0, 0.55);
  color: #fff;
}
.iw-float-gap { flex: 1 1 auto; }
/* Window buttons: one glued pair pinned to the right edge. */
.iw-float-actions {
  display: flex;
  align-items: center;
  gap: 2px;
  margin-left: auto;
  flex: 0 0 auto;
}
.iw-float-plus { margin-left: 0; font-size: 15px; flex: 0 0 auto; }
.iw-float-perm { flex: 0 0 auto; }
.iw-float-foot { display: flex; align-items: center; gap: 6px; }
.iw-float-dot {
  width: 7px;
  height: 7px;
  border-radius: 50%;
  background: var(--dsw-alias-state-success-primary, #3fa55a);
}
.iw-float-title-caret {
  margin-left: 2px;
  font-size: 9px;
  opacity: 0.62;
}
.iw-float-new-btn {
  flex: 0 0 auto;
  width: 18px;
  height: 18px;
  padding: 0;
  border: 0;
  border-radius: var(--dsw-radius-sm, 6px);
  background: transparent;
  color: var(--dsw-alias-label-secondary, inherit);
  font: inherit;
  font-size: 14px;
  line-height: 16px;
  cursor: pointer;
}
.iw-float-new-btn:hover { background: var(--dsw-alias-card-fill-hover, rgba(255, 255, 255, 0.1)); }
.iw-float-title-btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 3px;
  min-width: 0;
  /* 20 个字左右：标题是最能区分会话的东西，别只剩半截；但要给右侧按钮组让位。 */
  max-width: min(calc(100% - 96px), 21em);
  flex: 0 1 auto;
  padding: 1px 4px;
  border: 0;
  border-radius: var(--dsw-radius-sm, 6px);
  background: transparent;
  color: inherit;
  font: inherit;
  text-align: left;
  cursor: pointer;
  overflow: hidden;
}
/* The label truncates; the caret must never be the thing that gets clipped. */
/* 两个类的选择器：基础 .iw-float-title 也落在这个 span 上，靠顺序会被它压回去。 */
.iw-float-title-btn .iw-float-title-text {
  min-width: 0;
  max-width: 100%;
  font-size: 16px;
  line-height: 24px;
  letter-spacing: 0.1px;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  /* 按工作区取色（--iw-float-hue），再和正文主色混，浅色/深色都压得住对比度。 */
  color: color-mix(
    in oklab,
    hsl(var(--iw-float-hue, 214) 68% 52%) 72%,
    var(--dsw-alias-label-primary, currentColor)
  );
}
.iw-float-mode {
  flex: 0 0 auto;
  max-width: 132px;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  padding: 1px 7px;
  border-radius: var(--dsw-radius-sm, 6px);
  background: var(--dsw-alias-bg-layer-3, rgba(128, 128, 128, 0.12));
  color: var(--dsw-alias-label-secondary, inherit);
  font-size: 12.5px;
  line-height: 18px;
}
.iw-float-older {
  flex: 0 0 auto;
  padding: 2px 0 6px;
  text-align: center;
  font-size: 12.5px;
  line-height: 18px;
  color: var(--dsw-alias-label-tertiary, #81858c);
}
/* 已经到顶还继续上滑：内容被拉下来一段（回弹），到阈值自动加载更早一页。 */
.iw-float-puller {
  display: flex;
  align-items: flex-end;
  justify-content: center;
  overflow: hidden;
  padding-bottom: 4px;
  color: var(--dsw-alias-label-tertiary, #81858c);
  font-size: 12.5px;
  line-height: 16px;
  /* 高度跟着滚轮实时走，不加 transition——否则每来一个 wheel 事件都会重启过渡，
     看着像「拉不动」。 */
}
.iw-float-puller.armed { color: var(--dsw-alias-brand-primary, #4f7cf7); }
/* 还有更早历史时常驻的一行提示；点一下也能加载（手势之外的口子）。 */
.iw-float-older-hint {
  display: block;
  width: 100%;
  border: 0;
  background: transparent;
  cursor: pointer;
  color: var(--dsw-alias-label-tertiary, #81858c);
  text-align: center;
}
.iw-float-older-hint:hover { color: var(--dsw-alias-brand-primary, #4f7cf7); }
.iw-float-title-btn:hover { background: var(--dsw-alias-card-fill-hover, rgba(255, 255, 255, 0.08)); }
/* A model row must be clickable across its whole width, not just on the text. */
.iw-float-menu-item {
  width: 100%;
  min-height: 30px;
  justify-content: space-between;
  text-align: left;
}
.iw-float-menu-head {
  padding: 6px 10px 2px;
  font-size: 11px;
  color: var(--dsw-alias-label-tertiary, inherit);
}
.iw-float-menu { align-items: stretch; }
.iw-float-sessions .iw-float-menu-item { justify-content: flex-start; }
/* The new-session action stays reachable while the grouped list scrolls. */
.iw-float-menu-new {
  position: sticky;
  top: -5px;
  z-index: 1;
  margin: -5px -5px 2px;
  border-radius: 6px;
  background: var(--dsw-alias-bg-layer-2, rgba(20, 21, 24, 0.98));
  color: var(--dsw-alias-label-primary, inherit);
  font-weight: 600;
}
/* One workspace per section: a clickable label, then its conversations. The
   caret says whether that group is open; only one group is open at a time. */
.iw-float-group-head {
  display: flex;
  align-items: center;
  gap: 6px;
  padding: 8px 10px 4px;
  font-size: 12.5px;
  font-weight: 600;
  line-height: 20px;
  letter-spacing: 0.01em;
  color: var(--iw-group-color, var(--dsw-alias-label-secondary, inherit));
  text-transform: none;
}
.iw-float-group-toggle {
  width: 100%;
  border: 0;
  background: transparent;
  font: inherit;
  font-size: 12.5px;
  font-weight: 600;
  line-height: 20px;
  text-align: left;
  cursor: pointer;
  border-radius: var(--dsw-radius-sm, 6px);
}
.iw-float-group-toggle:hover { background: var(--dsw-alias-card-fill-hover, rgba(255, 255, 255, 0.08)); }
.iw-float-group-caret {
  flex: 0 0 12px;
  width: 12px;
  font-size: 12px;
  line-height: 1;
  color: var(--iw-group-color, var(--dsw-alias-label-secondary, inherit));
}
/* Sessions sit under their workspace name, the way a tree indents children. */
.iw-float-group-list { display: flex; flex-direction: column; gap: 2px; padding: 2px 0 4px 10px; }
.iw-float-group-list .iw-float-menu-item { font-size: 13.5px; padding-left: 8px; }
.iw-float-group-name { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.iw-float-group-badge {
  flex: 0 0 auto;
  padding: 0 5px;
  border-radius: 999px;
  background: var(--dsw-alias-state-success-primary, #3fa55a);
  color: #fff;
  font-size: 10px;
  line-height: 15px;
}
.iw-float-group-current > .iw-float-group-head { font-weight: 700; }
/* 「未分组」 is a bucket, not a workspace: it keeps the neutral label colour. */
.iw-float-group-current > .iw-float-group-head .iw-float-group-caret { color: inherit; }
.iw-float-title {
  font-size: 14px;
  font-weight: 600;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.iw-float-model { font-size: 11px; color: var(--dsw-alias-label-tertiary, inherit); }
.iw-float-icon {
  margin-left: auto;
  width: 20px;
  height: 20px;
  border: 0;
  border-radius: 6px;
  background: transparent;
  color: var(--dsw-alias-label-secondary, inherit);
  font: inherit;
  line-height: 1;
  cursor: pointer;
}
.iw-float-icon:hover { background: var(--dsw-alias-card-fill-hover, rgba(255, 255, 255, 0.08)); }
.iw-float-body {
  display: flex;
  flex: 1 1 auto;
  flex-direction: column;
  gap: 20px;
  /* A flex item's automatic minimum is its content, which pushed the composer
     below the card's border once the transcript grew. */
  min-height: 0;
  overflow-y: auto;
  padding: 2px 0;
}
.iw-float-empty { font-size: 12px; color: var(--dsw-alias-label-tertiary, inherit); padding: 6px 0; }
/* Transcript rows, shaped like the conversation: the user side is a
   right-aligned bubble with a clock under it, the assistant side is plain
   full-width markdown. Measured off DSH: bubble 20px corners, 10px 16px,
   14px/22px; body 14px/24px with 16px paragraph rhythm. */
.iw-float-row { display: flex; flex-direction: column; }
.iw-float-assistant {
  font-size: 14px;
  line-height: 24px;
}
.iw-float-user {
  align-items: flex-end;
  gap: 6px;
  font-size: 14px;
  line-height: 22px;
}
.iw-float-bubble {
  max-width: min(477px, 82%);
  padding: 10px 16px;
  border-radius: var(--dsw-radius-xl, 20px);
  background: var(--dsw-specific-bubble, #edf3fe);
  color: var(--dsw-alias-label-primary, inherit);
  font-size: 14px;
  line-height: 22px;
  word-break: break-word;
}
.iw-float-bubble .iw-float-md { line-height: 22px; }
/* The message you typed keeps its own line breaks (markdown collapsed single
   newlines); the answer itself is never clipped — only the activity line above
   the composer is a summarised one-liner. */
.iw-float-pre {
  display: -webkit-box;
  -webkit-box-orient: vertical;
  -webkit-line-clamp: 4;
  overflow: hidden;
  white-space: pre-wrap;
  overflow-wrap: anywhere;
}
/* An open question is a card, matching the conversation's own: an 11px eyebrow,
   a 16px question, numbered options, and the way back to the conversation. */
.iw-float-ask {
  align-self: stretch;
  border-radius: 16px;
  background: var(--dsw-alias-bg-layer-1, #ffffff);
  /* The conversation's card has no border: a hairline ring plus two soft
     shadows is what lifts it off the page. */
  box-shadow: 0 0 0 0.5px var(--dsw-alias-border-l1, rgba(0, 0, 0, 0.1)), 0 3px 8px rgba(0, 0, 0, 0.03), 0 0 16px rgba(0, 0, 0, 0.02);
  padding: 14px 16px 12px;
  display: flex;
  flex-direction: column;
  gap: 10px;
}
.iw-float-ask-head { display: flex; flex-direction: column; gap: 2px; }
.iw-float-ask-eyebrow { font-size: 11px; line-height: 16px; color: var(--dsw-alias-label-tertiary, #81858c); }
.iw-float-ask-title { font-size: 16px; line-height: 24px; color: var(--dsw-alias-label-primary, inherit); }
.iw-float-ask-options { display: flex; flex-direction: column; gap: 8px; }
.iw-float-ask-option {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 8px 12px 8px 8px;
  border-radius: 12px;
}
.iw-float-ask-index {
  flex: 0 0 auto;
  width: 20px;
  height: 20px;
  border-radius: 4px;
  background: var(--dsw-alias-bg-layer-3, rgba(0, 0, 0, 0.06));
  color: var(--dsw-alias-label-secondary, #61666b);
  font-size: 12px;
  line-height: 20px;
  text-align: center;
}
.iw-float-ask-label { font-size: 14px; line-height: 22px; color: var(--dsw-alias-label-primary, inherit); }
.iw-float-ask-desc { font-size: 13px; line-height: 20px; color: var(--dsw-alias-label-tertiary, #81858c); }
.iw-float-ask-foot { display: flex; align-items: center; justify-content: space-between; gap: 12px; }
.iw-float-ask-hint { font-size: 12.5px; line-height: 18px; color: var(--dsw-alias-label-tertiary, #81858c); }
.iw-float-ask-go { flex: 0 0 auto; }
/* 审批卡：和问答卡同一张纸，只是多一段「为什么要批」的说明。 */
.iw-float-approval-done { opacity: 0.9; }
/* 收起成球时，等着的审批用一个小告警点表示。 */
.iw-float-ball-btn { position: relative; }
.iw-float-ball-dot {
  position: absolute;
  top: 7px;
  right: 7px;
  width: 9px;
  height: 9px;
  border-radius: 50%;
  background: var(--dsw-alias-state-warn-primary, #d97706);
  box-shadow: 0 0 0 2px var(--dsw-alias-bg-layer-1, #ffffff);
}
.iw-float-approval-reason {
  font-size: 13px;
  line-height: 20px;
  color: var(--dsw-alias-label-secondary, #61666b);
  white-space: pre-wrap;
  overflow-wrap: anywhere;
}
/* The问答 card, borrowed from the conversation: the bubble is the user's own,
   header and question in the secondary colour, the picked answer in primary. */
.iw-float-question { display: flex; flex-direction: column; }
.iw-float-q-head { font-size: 12.5px; line-height: 20px; color: var(--dsw-alias-label-tertiary, #81858c); }
.iw-float-q-ask { font-size: 14px; line-height: 22px; color: var(--dsw-alias-label-secondary, #61666b); }
.iw-float-q-answer { font-size: 14px; line-height: 22px; color: var(--dsw-alias-label-primary, inherit); margin-top: 4px; }
.iw-float-q-wait { font-size: 13px; line-height: 20px; color: var(--dsw-alias-label-tertiary, #81858c); margin-top: 4px; }
.iw-float-meta {
  display: flex;
  align-items: center;
  gap: 6px;
  color: var(--dsw-alias-label-tertiary, #81858c);
}
.iw-float-clock { font-size: 13px; line-height: 20px; }
.iw-float-copy {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 22px;
  height: 20px;
  padding: 0;
  border: 0;
  border-radius: 6px;
  background: transparent;
  color: var(--dsw-alias-label-tertiary, #81858c);
  cursor: pointer;
}
.iw-float-copy:hover { background: var(--dsw-alias-bg-layer-3, rgba(127, 127, 127, 0.12)); }
.iw-float-text {
  font-size: 14px;
  line-height: 1.6;
  white-space: pre-wrap;
  word-break: break-word;
}
.iw-float-md { font-size: 14px; line-height: 24px; word-break: break-word; }
.iw-float-md-p { margin: 16px 0; }
.iw-float-md-p:first-child { margin-top: 0; }
.iw-float-md-p:last-child { margin-bottom: 0; }
.iw-float-md-h { margin: 32px 0 16px; font-weight: 600; line-height: 1.3; }
.iw-float-md-h4, .iw-float-md-h5, .iw-float-md-h6 { margin: 16px 0; }
.iw-float-md-h1 { font-size: 24px; }
.iw-float-md-h2 { font-size: 20px; }
.iw-float-md-h3 { font-size: 16px; }
.iw-float-md-h4 { font-size: 14px; }
.iw-float-md-h5, .iw-float-md-h6 { font-size: 14px; }
.iw-float-md-list { margin: 16px 0; padding-left: 18px; }
.iw-float-md-list li { margin: 0; }
.iw-float-md-list li:not(:first-child) { margin-top: 6px; }
/* Inline code, measured off the conversation's own rule (not-pre > code):
   inline-flex keeps the snippet on one line instead of breaking a path
   mid-word, 0.875em + a 0.5px hairline + 8px corners. */
.iw-float-md-code {
  display: inline-flex;
  align-items: center;
  box-sizing: border-box;
  padding: 0 5px;
  border-radius: var(--dsw-radius-sm, 8px);
  border: 0.5px solid var(--dsw-alias-border-l1, rgba(127, 127, 127, 0.24));
  background: var(--dsw-alias-markdown-inline-code, color-mix(in srgb, currentColor 7%, transparent));
  font-family: var(--ds-font-family-code, "SF Mono", ui-monospace, Menlo, monospace);
  font-size: 0.875em;
  line-height: inherit;
  color: inherit;
}
/* The conversation keeps the same 0.875em inside tables (11.375px at 13px). */
.iw-float-md-table code { font-size: 0.875em; }
.iw-float-md-link { color: var(--dsw-alias-brand-primary, #4b8bf5); text-decoration: none; }
.iw-float-md-link:hover { text-decoration: underline; }
/* Shaped like the conversation's block: 16px corners, a 42px header with the
   block name on the left and wrap/copy on the right, 11px/19px SF Mono body. */
/* mermaid 图：和代码块同样的圆角/描边，宽度撑满，装不下就横向滚动。 */
.iw-float-md-mermaid {
  margin: 8px 0;
  padding: 10px 8px;
  border: 0.5px solid var(--dsw-alias-border-l1, rgba(255, 255, 255, 0.1));
  border-radius: var(--dsw-radius-sm, 6px);
  background: var(--dsw-alias-bg-layer-1, transparent);
  overflow: auto;
}
.iw-float-md-mermaid-svg svg {
  display: block;
  max-width: 100%;
  height: auto;
  margin: 0 auto;
}
.iw-float-md-mermaid-status {
  padding: 6px 4px;
  color: var(--dsw-alias-label-tertiary, #7b8492);
  font-size: 12px;
}
.iw-float-md-mermaid-note {
  margin-bottom: 6px;
  color: var(--dsw-alias-label-tertiary, #7b8492);
  font-size: 11.5px;
}
.iw-float-md-codeblock {
  margin: 8px 0;
  border-radius: 16px;
  overflow: hidden;
  background: color-mix(in srgb, var(--dsw-alias-label-primary, #0f1115) 4%, transparent);
}
.iw-float-md-codehead {
  display: flex;
  align-items: center;
  justify-content: space-between;
  height: 42px;
  padding: 0 10px 0 22px;
  color: var(--dsw-alias-label-tertiary, inherit);
  font-size: 11px;
}
.iw-float-md-codelang { color: var(--dsw-alias-label-tertiary, inherit); }
.iw-float-md-codeacts { display: flex; align-items: center; gap: 2px; }
.iw-float-md-codeact {
  display: grid;
  place-items: center;
  width: 24px;
  height: 24px;
  padding: 0;
  border: 0;
  border-radius: 6px;
  background: transparent;
  color: var(--dsw-alias-label-tertiary, inherit);
  cursor: pointer;
}
.iw-float-md-codeact:hover {
  color: var(--dsw-alias-label-primary, inherit);
  background: color-mix(in srgb, var(--dsw-alias-label-primary, #0f1115) 8%, transparent);
}
.iw-float-md-codeact.on { color: var(--dsw-alias-label-primary, inherit); }
.iw-float-md-pre {
  margin: 0;
  padding: 6px 22px 20px;
  overflow-x: hidden;
  overflow-y: auto;
  max-height: 260px;
  font-family: var(--ds-font-family-code, "SF Mono", "JetBrains Mono", ui-monospace, Menlo, monospace);
  font-size: 11px;
  line-height: 19px;
  color: var(--dsw-alias-label-primary, inherit);
}
.iw-float-md-line { white-space: pre; }
.iw-float-md-wrapped .iw-float-md-line { white-space: pre-wrap; overflow-wrap: anywhere; word-break: break-word; }
/* Long code lines wrap inside the narrow card instead of scrolling sideways. */
.iw-float-md-quote {
  margin: 6px 0;
  padding-left: 8px;
  border-left: 2px solid var(--dsw-alias-border-l2, rgba(255, 255, 255, 0.18));
  color: var(--dsw-alias-label-secondary, inherit);
}
.iw-float-md-hr { height: 1px; margin: 8px 0; background: var(--dsw-alias-border-l1, rgba(255, 255, 255, 0.1)); }
.iw-float-md-img {
  display: block;
  max-width: 100%;
  margin: 6px 0;
  border-radius: 6px;
  border: 0.5px solid var(--dsw-alias-border-l1, rgba(255, 255, 255, 0.1));
}
/* 图片文件不在了：一行说明，别只留一枚裂图标。 */
.iw-float-img-missing {
  display: inline-flex;
  align-items: center;
  max-width: 100%;
  padding: 4px 10px;
  margin: 6px 0;
  border-radius: var(--dsw-radius-sm, 6px);
  background: var(--dsw-alias-bg-layer-3, rgba(128, 128, 128, 0.12));
  color: var(--dsw-alias-label-tertiary, inherit);
  font-size: 12.5px;
  line-height: 18px;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.iw-float-pic-missing {
  display: flex;
  align-items: center;
  justify-content: center;
  max-width: 220px;
  min-height: 40px;
  padding: 6px 12px;
  border-radius: 8px;
  background: var(--dsw-alias-bg-layer-3, rgba(128, 128, 128, 0.12));
  color: var(--dsw-alias-label-tertiary, inherit);
  font-size: 12.5px;
  line-height: 18px;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.iw-float-filelist { display: flex; flex-direction: column; gap: 4px; }
.iw-float-file {
  display: flex;
  flex-direction: row;
  align-items: center;
  gap: 8px;
  padding: 5px 8px;
  border: 0.5px solid var(--dsw-alias-border-l1, rgba(255, 255, 255, 0.1));
  border-radius: 8px;
  background: var(--dsw-alias-card-fill, rgba(255, 255, 255, 0.05));
  color: inherit;
  font: inherit;
  text-align: left;
  cursor: pointer;
}
.iw-float-file:hover { background: var(--dsw-alias-card-fill-hover, rgba(255, 255, 255, 0.09)); }
/* One line per file: the name takes the room, the counts sit at the right edge
   where the eye scans for them. */
.iw-float-file-name {
  flex: 1 1 auto;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  font-size: 11.5px;
  font-weight: 600;
}
.iw-float-file-desc {
  flex: 0 0 auto;
  display: inline-flex;
  align-items: baseline;
  gap: 6px;
  max-width: 55%;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  font-size: 10.5px;
  font-variant-numeric: tabular-nums;
  color: var(--dsw-alias-label-tertiary, inherit);
}
.iw-float-add { color: var(--dsw-alias-state-success-primary, #3fa55a); }
.iw-float-del { color: var(--dsw-alias-state-danger-primary, #e5534b); }
.iw-float-running { font-size: 11.5px; color: var(--dsw-alias-label-tertiary, inherit); }
/* The composer, shaped like DSH's own: one round container holding the field
   and a control row — attach, permission, model, round send. */
.iw-float-input {
  /* The suggestion list is absolutely positioned above this box, so the box is
     its containing block. */
  position: relative;
  display: flex;
  flex: 0 0 auto;
  flex-direction: column;
  gap: 6px;
  padding: 10px 10px 8px 14px;
  border: 0.5px solid var(--dsw-alias-border-l1, rgba(127, 127, 127, 0.22));
  border-radius: 16px;
  background: var(--dsw-alias-bg-layer-1, transparent);
}
.iw-float-textarea {
  width: 100%;
  min-height: 44px;
  max-height: 140px;
  resize: none;
  padding: 0;
  border: 0;
  background: transparent;
  color: var(--dsw-alias-label-primary, inherit);
  font: inherit;
  font-size: 14px;
  line-height: 22px;
}
.iw-float-textarea::placeholder { color: var(--dsw-alias-label-tertiary, inherit); }
.iw-float-textarea:focus { outline: none; }
.iw-float-foot { display: flex; align-items: center; gap: 6px; }
.iw-float-plus {
  display: grid;
  place-items: center;
  width: 28px;
  height: 28px;
  flex: 0 0 auto;
  padding: 0;
  border: 0.5px solid var(--dsw-alias-border-l1, rgba(127, 127, 127, 0.22));
  border-radius: 50%;
  background: transparent;
  color: var(--dsw-alias-label-secondary, inherit);
  cursor: pointer;
}
.iw-float-plus:hover { background: var(--dsw-alias-card-fill-hover, rgba(127, 127, 127, 0.1)); }
.iw-float-perm {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  flex: 0 0 auto;
  max-width: 46%;
  padding: 4px 8px;
  border: 0.5px solid var(--dsw-alias-border-l1, rgba(127, 127, 127, 0.22));
  border-radius: 999px;
  background: transparent;
  color: var(--dsw-alias-label-secondary, inherit);
  font: inherit;
  font-size: 13px;
  cursor: pointer;
}
.iw-float-perm:hover { background: var(--dsw-alias-card-fill-hover, rgba(127, 127, 127, 0.1)); }
.iw-float-perm-text { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.iw-float-foot-chip {
  display: inline-flex;
  align-items: center;
  gap: 2px;
  flex: 0 1 auto;
  min-width: 0;
  padding: 4px 6px;
  border: 0;
  border-radius: 8px;
  background: transparent;
  color: var(--dsw-alias-label-secondary, inherit);
  font: inherit;
  font-size: 13px;
  cursor: pointer;
}
.iw-float-foot-chip:hover { background: var(--dsw-alias-card-fill-hover, rgba(127, 127, 127, 0.1)); }
.iw-float-foot-chip-text {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  max-width: 220px;
}
.iw-float-foot-model { max-width: 46%; }
.iw-float-send {
  display: grid;
  place-items: center;
  width: 30px;
  height: 30px;
  flex: 0 0 auto;
  margin-left: 2px;
  padding: 0;
  border: 0;
  border-radius: 50%;
  background: var(--dsw-alias-bg-accent, #3b6ef0);
  color: #fff;
  cursor: pointer;
}
.iw-float-send:hover { filter: brightness(1.06); }
.iw-float-send:disabled { opacity: 0.8; cursor: default; filter: none; }
/* 终端面孔：卡片里画的是一段普通文本（颜色/光标转义被折掉），
   外层留出固定高度，命令输出自己滚动。 */
.iw-float-icon.on {
  color: var(--dsw-alias-brand-primary, #4f7cf7);
  background: var(--dsw-alias-interactive-bg-hover, rgba(127, 127, 127, 0.14));
}
.iw-float-body-term { gap: 0; padding: 0; overflow: hidden; }
.iw-float-term {
  display: flex;
  flex: 1 1 auto;
  flex-direction: column;
  gap: 6px;
  min-height: 0;
  padding: 8px 10px 10px;
  border: 0.5px solid var(--dsw-alias-border-l1, rgba(127, 127, 127, 0.22));
  border-radius: 12px;
  background: var(--dsw-alias-bg-base, #1b1d21);
}
.iw-float-term-bar {
  display: flex;
  flex: 0 0 auto;
  align-items: center;
  gap: 8px;
  font-size: 11.5px;
  color: var(--dsw-alias-label-tertiary, inherit);
}
.iw-float-term-status { flex: 0 0 auto; color: var(--dsw-alias-label-secondary, inherit); }
.iw-float-term-hint { flex: 1 1 auto; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.iw-float-term-btn {
  flex: 0 0 auto;
  padding: 1px 8px;
  border: 0.5px solid var(--dsw-alias-border-l2, rgba(127, 127, 127, 0.3));
  border-radius: 999px;
  background: transparent;
  color: var(--dsw-alias-label-secondary, inherit);
  font: inherit;
  font-size: 11px;
  cursor: pointer;
}
.iw-float-term-btn:hover:enabled { background: var(--dsw-alias-card-fill-hover, rgba(127, 127, 127, 0.12)); color: var(--dsw-alias-label-primary, inherit); }
.iw-float-term-btn:disabled { opacity: 0.45; cursor: default; }
.iw-float-term-screen {
  flex: 1 1 auto;
  min-height: 0;
  margin: 0;
  overflow: auto;
  font-family: var(--ds-font-family-code, ui-monospace, SFMono-Regular, Menlo, monospace);
  font-size: 12px;
  line-height: 17px;
  white-space: pre-wrap;
  overflow-wrap: anywhere;
  color: var(--dsw-alias-label-primary, inherit);
}
.iw-float-term-form { display: flex; flex: 0 0 auto; gap: 6px; }
.iw-float-term-input {
  flex: 1 1 auto;
  min-width: 0;
  height: 28px;
  padding: 0 10px;
  border: 0.5px solid var(--dsw-alias-border-l1, rgba(127, 127, 127, 0.22));
  border-radius: 8px;
  background: var(--dsw-alias-bg-layer-2, transparent);
  color: var(--dsw-alias-label-primary, inherit);
  font: inherit;
  font-family: var(--ds-font-family-code, ui-monospace, SFMono-Regular, Menlo, monospace);
  font-size: 12px;
  outline: none;
}
.iw-float-term-input:focus { border-color: var(--dsw-alias-brand-primary, #4f7cf7); }
.iw-float-term-send {
  flex: 0 0 auto;
  width: 28px;
  height: 28px;
  padding: 0;
  border: 0;
  border-radius: 50%;
  background: var(--dsw-alias-bg-accent, #3b6ef0);
  color: #fff;
  font-size: 13px;
  line-height: 1;
  cursor: pointer;
}
.iw-float-term-send:disabled { opacity: 0.6; cursor: default; }
.iw-float-term-empty { padding: 16px 14px; font-size: 13px; color: var(--dsw-alias-label-tertiary, inherit); }
/* DSH's terminal view fills its own sidebar tab; inside the card it must be
   bounded to the body, or xterm measures the content height (3000px) and the
   screen spills out of the card. */
.iw-float-term-host {
  display: flex;
  flex: 1 1 auto;
  flex-direction: column;
  min-height: 0;
  height: 100%;
  overflow: hidden;
  border-radius: 12px;
}
.iw-float-term-host > section {
  flex: 1 1 auto;
  min-height: 0;
  height: 100%;
}
/* Stop is the send button with a square glyph: same circle, same brand fill,
   only the icon changes. It used to be repainted here (label/error colour),
   which made the running state look like a different control. */
.iw-float-stop { background: var(--dsw-alias-bg-accent, #3b6ef0); color: #fff; }
/* Resize: four edge strips plus a marked corner. The strips are invisible but
   wide enough to hit, and each carries the cursor the edge implies. */
.iw-float-grip { position: absolute; touch-action: none; z-index: 2; }
.iw-float-grip-n { top: 0; left: 8px; right: 8px; height: 5px; cursor: ns-resize; }
.iw-float-grip-s { bottom: 0; left: 8px; right: 8px; height: 5px; cursor: ns-resize; }
.iw-float-grip-w { left: 0; top: 8px; bottom: 8px; width: 5px; cursor: ew-resize; }
.iw-float-grip-e { right: 0; top: 8px; bottom: 8px; width: 5px; cursor: ew-resize; }
.iw-float-resize {
  position: absolute;
  right: 0;
  bottom: 0;
  width: 18px;
  height: 18px;
  cursor: nwse-resize;
  touch-action: none;
  z-index: 3;
  opacity: 0.75;
  background:
    linear-gradient(135deg, transparent 0 42%, currentColor 42% 47%, transparent 47% 62%, currentColor 62% 67%, transparent 67% 100%);
  color: var(--dsw-alias-label-tertiary, rgba(255, 255, 255, 0.5));
  border-bottom-right-radius: var(--dsw-radius-lg, 12px);
}
.iw-float-resize:hover { opacity: 1; background-color: var(--dsw-alias-card-fill-hover, rgba(255, 255, 255, 0.08)); }
.iw-float-ball-btn {
  width: 44px;
  height: 44px;
  border: 0.5px solid var(--dsw-alias-border-l2, rgba(255, 255, 255, 0.16));
  border-radius: 50%;
  background: var(--dsw-alias-bg-layer-1, rgba(30, 32, 36, 0.96));
  box-shadow: var(--dsw-elevation-prominent, 0 10px 24px rgba(0, 0, 0, 0.35));
  color: var(--dsw-alias-label-primary, inherit);
  font: inherit;
  font-size: 12.5px;
  font-weight: 600;
  cursor: pointer;
}

/* 设置页外框：右上角一行版本块，下面是两列。 */
.iw-settings-wrap {
  display: flex;
  flex-direction: column;
  gap: 10px;
  max-width: 760px;
}
.iw-settings-head {
  display: flex;
  align-items: center;
  justify-content: flex-end;
  min-height: 26px;
}
.iw-settings-version {
  display: flex;
  align-items: center;
  gap: 8px;
}
.iw-settings-version-current {
  font-size: 12px;
  color: var(--dsw-alias-label-secondary, #61666b);
  font-variant-numeric: tabular-nums;
}
.iw-settings-version-state {
  font-size: 12px;
  color: var(--dsw-alias-label-tertiary, #8b93a1);
}
.iw-settings-version-state.new { color: var(--dsw-alias-state-success-primary, #2fa79a); }
.iw-settings-version-state.failed { color: var(--dsw-alias-state-error-primary, #d9534f); }

/* The plugin's own settings section: a page, not a row inside 通用设置. */
.iw-settings-section {
  display: flex;
  flex-direction: column;
  gap: 2px;
  padding: 4px 0 16px;
  max-width: 720px;
}

/* 设置页两列（版面参考 dsh-im）：左列分区标题，右列只画当前分区。
   以前每块都是一行折叠项，要再点一次「设置 ▾ / 查看 N」；现在点标题就是展开。 */
.iw-settings-split {
  flex-direction: row;
  align-items: flex-start;
  gap: 18px;
  max-width: 760px;
}
.iw-settings-nav {
  flex: 0 0 148px;
  display: flex;
  flex-direction: column;
  gap: 2px;
  padding: 2px 0;
}
.iw-settings-nav-item {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  width: 100%;
  padding: 8px 10px;
  border: 0;
  border-radius: 10px;
  background: transparent;
  color: var(--dsw-alias-label-secondary, #61666b);
  font: inherit;
  font-size: 13px;
  text-align: left;
  cursor: pointer;
}
/* 选中态用 DSH 自己左侧导航的颜色（浅色主题 #ebeef2），别拿 bg-layer-*：
   那三个 token 在浅色主题里全是 #fff，选中了也看不出来。 */
.iw-settings-nav-item:hover { background: var(--dsw-alias-interactive-bg-hover, rgba(38, 49, 72, .06)); }
.iw-settings-nav-item.on {
  background: var(--dsw-specific-sidebar-nav-item-active, rgba(127, 127, 127, .16));
  color: var(--dsw-alias-label-primary, inherit);
  font-weight: 600;
}
.iw-settings-nav-item:focus-visible {
  outline: 1.5px solid var(--dsw-alias-brand-primary, rgba(80, 130, 255, .8));
  outline-offset: -1.5px;
}
.iw-settings-nav-count {
  min-width: 18px;
  padding: 0 6px;
  border-radius: 999px;
  background: var(--dsw-alias-interactive-bg-hover, rgba(127, 127, 127, .14));
  color: var(--dsw-alias-label-caption, inherit);
  font-size: 11px;
  font-weight: 500;
  text-align: center;
}
.iw-settings-pane {
  flex: 1 1 auto;
  min-width: 260px;
}
.iw-settings-pane-body {
  display: flex;
  flex-direction: column;
  gap: 2px;
}
.iw-settings-pane-body .iw-settings-item:first-child {
  border-top: 0;
  padding-top: 0;
}
/* 右栏比整页窄：字体预览放到控件下面，别和输入框挤成两条。 */
.iw-settings-pane .iw-font-settings { flex-direction: column; gap: 10px; }
.iw-settings-pane .iw-font-preview { width: 100%; max-height: 150px; }
/* 右栏窄，语言服务行的说明文字别把按钮挤到下一行。 */
.iw-settings-pane .iw-lsp-meta { min-width: 96px; }
.iw-settings-pane .iw-lsp-lang { font-size: 12px; }

/* 语言服务在右栏里直接铺开，不需要再套一层折叠的边框。 */
.iw-lsp-pane { display: flex; flex-direction: column; gap: 2px; }
.iw-settings-section .iw-settings-item:first-child { border-top: 0; padding-top: 0; }
.iw-settings-item {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  padding: 6px 0;
  border-top: 0.5px solid var(--dsw-alias-border-l1, rgba(255, 255, 255, 0.06));
}
.iw-settings-item:first-child { border-top: 0; }
.iw-settings-item-label { font-size: 12.5px; color: var(--dsw-alias-label-primary, inherit); }
/* 「字体」这一行：按钮要像能点开的样子（文字 + 当前值 + 箭头）。 */
.iw-settings-fold {
  display: inline-flex;
  align-items: center;
  gap: 6px;
}
/* 倒三角用 CSS 画，比字形大一号，点开/收起会翻转。 */
.iw-settings-fold-caret {
  width: 0;
  height: 0;
  margin-left: 2px;
  border-left: 7px solid transparent;
  border-right: 7px solid transparent;
  border-top: 8px solid currentColor;
  opacity: 0.85;
  transition: transform 0.12s ease;
}
.iw-settings-fold-caret.open { transform: rotate(180deg); }
.iw-font-hint {
  padding: 0 0 8px 46px;
  font-size: 11px;
  color: var(--dsw-alias-state-warn-primary, #d99a00);
}
.iw-font-family {
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 0 0 8px;
}
.iw-font-family-label {
  flex: 0 0 36px;
  font-size: 12px;
  color: var(--dsw-alias-label-secondary, inherit);
}
.iw-settings-select {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  flex: 1 1 auto;
  max-width: 260px;
  padding: 4px 8px;
  border: 0.5px solid var(--dsw-alias-border-l2, rgba(255, 255, 255, 0.12));
  border-radius: var(--dsw-radius-sm, 6px);
  background: var(--dsw-alias-bg-layer-1, transparent);
  color: var(--dsw-alias-label-primary, inherit);
  font: inherit;
  font-size: 12px;
  text-align: left;
  cursor: pointer;
}
.iw-settings-select:hover { background: var(--dsw-alias-interactive-bg-hover, rgba(255, 255, 255, 0.06)); }
.iw-settings-select-value {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.iw-settings-select-caret {
  flex: 0 0 auto;
  width: 0;
  height: 0;
  border-left: 4px solid transparent;
  border-right: 4px solid transparent;
  border-top: 5px solid currentColor;
  opacity: 0.7;
}
.iw-font-menu {
  position: fixed;
  z-index: 140;
  max-height: 260px;
  overflow: auto;
  padding: 4px;
  /* 列表叠在设置控件上方，半透明会透出下面的按钮，直接用不透明的层底色。 */
  background: var(--dsw-alias-bg-layer-1, var(--dsw-alias-bg-overlay, #23262b));
  border: 0.5px solid var(--dsw-alias-border-l1, rgba(255, 255, 255, 0.08));
  border-radius: var(--dsw-radius-md, 8px);
  box-shadow: var(--dsw-elevation-prominent, 0 18px 48px rgba(0, 0, 0, 0.45));
}
.iw-font-option {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  width: 100%;
  padding: 5px 8px;
  border: 0;
  border-radius: 4px;
  background: transparent;
  color: var(--dsw-alias-label-primary, inherit);
  font: inherit;
  font-size: 12px;
  text-align: left;
  cursor: pointer;
}
.iw-font-option:hover { background: var(--dsw-alias-interactive-bg-hover, rgba(255, 255, 255, 0.06)); }
.iw-font-option.on { color: var(--dsw-alias-state-business-primary, #4a7dff); }
.iw-font-option-missing { font-size: 10.5px; color: var(--dsw-alias-label-tertiary, inherit); }
.iw-settings-group {
  margin: 10px 0 2px;
  font-size: 11px;
  color: var(--dsw-alias-label-tertiary, inherit);
}
.iw-settings-body {
  padding: 4px 0 8px 10px;
  border-left: 1.5px solid var(--dsw-alias-border-l1, rgba(255, 255, 255, 0.08));
}

/* Tab context menu: DSH's menu surface, with the panel's own typography. */
.iw-menu-backdrop {
  position: absolute;
  inset: 0;
  z-index: 70;
  background: transparent;
}
.iw-menu {
  position: fixed;
  overflow-y: auto;
  overscroll-behavior: contain;
  min-width: 232px;
  padding: 5px;
  border: 0.5px solid var(--dsw-alias-border-l2, rgba(255, 255, 255, 0.1));
  border-radius: var(--dsw-radius-md, 10px);
  background: var(--dsw-specific-menu, var(--dsw-alias-bg-layer-2, #23262b));
  backdrop-filter: var(--dsw-menu-backdrop-filter, none);
  box-shadow: var(--dsw-elevation-prominent, 0 12px 32px rgba(0, 0, 0, 0.35));
  color: var(--dsw-alias-label-primary, inherit);
}
.iw-menu-item {
  display: flex;
  align-items: center;
  gap: 9px;
  width: 100%;
  height: 27px;
  padding: 0 9px;
  border: 0;
  border-radius: var(--dsw-radius-sm, 6px);
  background: transparent;
  color: inherit;
  font: inherit;
  font-size: 12.5px;
  line-height: 27px;
  text-align: left;
  cursor: pointer;
}
.iw-menu-item:hover { background: var(--dsw-alias-interactive-bg-hover, rgba(255, 255, 255, 0.08)); }
.iw-menu-item:focus-visible {
  outline: none;
  box-shadow: inset 0 0 0 2px var(--dsw-focus-ring-color, var(--dsw-alias-state-business-primary, #4a7dff));
}
.iw-menu-icon {
  display: inline-flex;
  flex: none;
  align-items: center;
  justify-content: center;
  width: 14px;
  color: var(--dsw-alias-label-secondary, inherit);
}
.iw-menu-label { flex: 1 1 auto; }
/* A labelled group inside a menu (the tree menu's Git section). */
.iw-menu-section {
  padding: 8px 9px 3px;
  color: var(--dsw-alias-label-secondary, #98a0ad);
  font-size: 11px;
  letter-spacing: 0.04em;
}

/* Centered overlay for the tree menu's difference view and pickers. */
.iw-overlay {
  position: fixed;
  inset: 0;
  z-index: 90;
  display: flex;
  align-items: center;
  justify-content: center;
  background: rgba(0, 0, 0, 0.35);
}
/* A diff opened from a dialog must paint above that dialog's backdrop. */
.iw-overlay-top { z-index: 95; }
.iw-overlay .iw-pop {
  position: static;
  width: min(940px, 92vw);
  max-height: min(76vh, 860px);
}
.iw-overlay .iw-diff-body,
.iw-overlay .iw-pick-body { flex: 1 1 auto; min-height: 0; }
.iw-overlay .iw-pop.iw-diff-pop {
  width: min(1280px, 96vw);
  max-height: min(82vh, 900px);
}
/* 环境选择器比差异视图窄得多：一列「环境名 + 库数」，不要铺满一屏。 */
.iw-overlay .iw-pop.iw-env-pop { width: min(420px, 92vw); max-height: min(60vh, 480px); }
.iw-pop-close {
  border: 0;
  border-radius: 4px;
  background: transparent;
  color: var(--dsw-alias-label-secondary, #98a0ad);
  font-size: 15px;
  line-height: 18px;
  padding: 0 6px;
  cursor: pointer;
}
.iw-pop-close:hover { background: var(--dsw-alias-interactive-bg-hover, rgba(255, 255, 255, 0.08)); }
.iw-diff-body {
  overflow: auto;
  padding: 6px 0;
  font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
  font-size: 12px;
  line-height: 1.55;
}
.iw-diff-line { padding: 0 12px; white-space: pre; }
.iw-diff-line.add { background: rgba(80, 180, 110, 0.16); }
.iw-diff-line.del { background: rgba(220, 90, 90, 0.16); }
.iw-diff-line.hunk { color: var(--dsw-alias-label-secondary, #98a0ad); }
/* IDEA 式并排差异：左右各自横向滚动，行号固定，内容不会串栏。 */
.iw-diff-columns {
  flex: 0 0 25px;
  display: grid;
  grid-template-columns: 1fr 1fr;
  align-items: center;
  border-bottom: 1px solid var(--dsw-alias-border-l1, #2c3038);
  background: color-mix(in srgb, var(--dsw-alias-bg-layer-2, #2a2e35) 55%, transparent);
  color: var(--dsw-alias-label-secondary, #98a0ad);
  font-size: 10.5px;
}
.iw-diff-column { padding: 0 9px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.iw-diff-column + .iw-diff-column { border-left: 1px solid var(--dsw-alias-border-l1, #2c3038); }
.iw-diff-grid {
  flex: 1 1 auto;
  min-height: 0;
  overflow-y: auto;
  overflow-x: hidden;
  padding: 4px 0 8px;
  background: var(--dsw-alias-bg-base, #1b1d21);
  font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
  font-size: 12px;
  line-height: 18px;
}
.iw-diff-panes { display: flex; align-items: flex-start; min-width: 0; }
.iw-diff-pane {
  flex: 1 1 0;
  min-width: 0;
  display: flex;
  align-items: flex-start;
}
.iw-diff-pane.old { border-right: 1px solid var(--dsw-alias-border-l1, #2c3038); }
.iw-diff-gutter {
  flex: 0 0 44px;
  align-self: stretch;
  background: color-mix(in srgb, var(--dsw-alias-bg-layer-2, #2a2e35) 35%, transparent);
}
.iw-diff-no-cell {
  height: 18px;
  padding: 0 7px;
  box-sizing: border-box;
  text-align: right;
  color: var(--dsw-alias-label-secondary, #98a0ad);
  user-select: none;
  font-size: 10.5px;
  line-height: 18px;
  overflow: hidden;
}
.iw-diff-no-cell.del { background: rgba(220, 90, 90, 0.20); }
.iw-diff-no-cell.add { background: rgba(80, 180, 110, 0.20); }
.iw-diff-no-cell.mod { background: rgba(91, 156, 246, 0.18); }
.iw-diff-code-scroll {
  flex: 1 1 auto;
  min-width: 0;
  overflow-x: auto;
  overflow-y: hidden;
  scrollbar-width: thin;
}
.iw-diff-code-row {
  height: 18px;
  min-width: 100%;
  width: max-content;
  padding: 0 9px;
  box-sizing: border-box;
  white-space: pre;
  color: var(--dsw-alias-label-primary, #e6e8ec);
  line-height: 18px;
}
.iw-diff-code-row.del { background: rgba(220, 90, 90, 0.20); }
.iw-diff-code-row.add { background: rgba(80, 180, 110, 0.20); }
.iw-diff-code-row.mod { background: rgba(91, 156, 246, 0.18); }
.iw-pick-body { overflow: auto; padding: 4px; }
.iw-pick-row {
  display: flex;
  flex-direction: column;
  gap: 2px;
  width: 100%;
  padding: 7px 10px;
  border: 0;
  border-radius: 6px;
  background: transparent;
  color: inherit;
  font: inherit;
  text-align: left;
  cursor: pointer;
}
.iw-pick-row:hover { background: var(--dsw-alias-interactive-bg-hover, rgba(255, 255, 255, 0.08)); }
.iw-pick-main { font-family: ui-monospace, monospace; font-size: 12.5px; }
.iw-pick-sub { color: var(--dsw-alias-label-secondary, #98a0ad); font-size: 11.5px; }

.iw-menu-sep {
  height: 0.5px;
  margin: 5px 8px;
  background: var(--dsw-alias-border-l1, rgba(255, 255, 255, 0.08));
}

/* ---- Setup guide (LSP seam missing) -------------------------------------- */
.iw-setup-backdrop {
  position: absolute;
  inset: 0;
  z-index: 80;
  display: flex;
  align-items: center;
  justify-content: center;
  background: rgba(0, 0, 0, 0.5);
}
.iw-setup {
  width: min(640px, calc(100% - 48px));
  max-height: calc(100% - 64px);
  overflow: auto;
  padding: 22px 24px 18px;
  border: 0.5px solid var(--dsw-alias-border-l2, rgba(255, 255, 255, 0.1));
  border-radius: var(--dsw-radius-lg, 14px);
  /* 菜单底色是半透明的（浅色主题 0.7），面板空状态会透上来；这张卡片用实底。 */
  background: var(--dsw-alias-bg-layer-2, #23262b);
  box-shadow: var(--dsw-elevation-prominent, 0 12px 32px rgba(0, 0, 0, 0.35));
  color: var(--dsw-alias-label-primary, #e6e8ec);
  font-size: 13px;
  line-height: 1.7;
}
.iw-setup-title {
  margin-bottom: 10px;
  font-size: 15px;
  font-weight: 600;
}
.iw-setup-body p {
  margin: 0 0 8px;
  color: var(--dsw-alias-label-secondary, #98a0ad);
}
.iw-setup-steps {
  margin: 0 0 14px;
  padding-left: 20px;
  color: var(--dsw-alias-label-secondary, #98a0ad);
}
.iw-setup-steps li { margin-bottom: 10px; }
.iw-setup-steps a { color: var(--dsw-alias-brand-primary, #5b9dff); }
/* 第 1 步的按钮、第 2 步的链接：贴在各自那一步下面，不跟正文挤成一行。 */
.iw-setup-step-action { margin-top: 8px; }
.iw-setup-status {
  margin-top: 6px;
  color: var(--dsw-alias-label-secondary, #98a0ad);
  font-size: 12px;
}
.iw-setup-status.failed { color: #d9822b; }
.iw-setup-status.success { color: #2fa79a; }
.iw-setup-pipeline { margin-bottom: 12px; }
.iw-setup-pipeline .iw-setup-status.failed { white-space: pre-wrap; word-break: break-word; }
.iw-setup-linkish {
  margin-top: 6px;
  padding: 0;
  border: 0;
  background: transparent;
  color: var(--dsw-alias-brand-primary, #5b9dff);
  font: inherit;
  font-size: 12px;
  text-decoration: underline;
  cursor: pointer;
}
.iw-setup-manual {
  width: 100%;
  margin-top: 8px;
  padding: 8px 10px;
  border: 0.5px solid var(--dsw-alias-border-l2, rgba(255, 255, 255, 0.1));
  border-radius: var(--dsw-radius-sm, 6px);
  background: var(--dsw-alias-bg-layer-1, #1b1d22);
  color: var(--dsw-alias-label-secondary, #98a0ad);
  font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
  font-size: 11.5px;
  resize: vertical;
}
.iw-setup-step-action a { font-size: 12.5px; }
.iw-setup-still {
  margin-bottom: 12px;
  color: #e0a35c;
}
.iw-setup-actions {
  display: flex;
  justify-content: flex-end;
  align-items: center;
  flex-wrap: wrap;
  gap: 8px;
}
/* 管道包一键更新：放在弹窗右下角，用 DSH 主按钮的实心色和前景色。 */
.iw-btn.iw-setup-cta {
  min-width: 132px;
  height: 30px;
  padding: 0 14px;
  border: 0;
  border-radius: var(--dsw-radius-md, 8px);
  background: var(--dsw-alias-button-primary-fill, var(--dsw-alias-brand-primary, #5b9dff));
  color: var(--dsw-alias-label-primary-foreground, #fff);
  font-size: 12.5px;
  font-weight: 600;
  white-space: nowrap;
}
.iw-btn.iw-setup-cta:hover {
  background: var(--dsw-alias-button-primary-hover, var(--dsw-alias-brand-primary, #5b9dff));
  color: var(--dsw-alias-label-primary-foreground, #fff);
}
.iw-btn.iw-setup-cta:active {
  background: var(--dsw-alias-button-primary-fill, var(--dsw-alias-brand-primary, #5b9dff));
}
.iw-btn.iw-setup-cta:disabled {
  opacity: 0.55;
  cursor: default;
}
/* 使用反馈：两个入口都指向 GitHub Issue Forms，卡片本身只负责分流和说明。 */
.iw-feedback { width: min(560px, calc(100% - 48px)); }
.iw-feedback-intro {
  margin: 0 0 14px;
  color: var(--dsw-alias-label-secondary, #98a0ad);
}
.iw-feedback-options {
  display: flex;
  flex-direction: column;
  gap: 8px;
  margin-bottom: 16px;
}
.iw-feedback-option {
  display: flex;
  align-items: center;
  gap: 12px;
  padding: 12px 14px;
  border: 1px solid var(--dsw-alias-border-secondary, rgba(255, 255, 255, 0.1));
  border-radius: var(--dsw-radius-medium, 8px);
  background: var(--dsw-specific-menu, rgba(255, 255, 255, 0.03));
  color: inherit;
  text-decoration: none;
  transition: background 90ms ease, border-color 90ms ease;
}
.iw-feedback-option:hover {
  border-color: var(--dsw-alias-border-l2, rgba(255, 255, 255, 0.16));
  background: var(--dsw-alias-interactive-bg-hover, rgba(127, 127, 127, 0.14));
}
.iw-feedback-optioncopy {
  display: flex;
  flex: 1 1 auto;
  flex-direction: column;
  gap: 2px;
  min-width: 0;
}
.iw-feedback-optiontitle { font-size: 13.5px; font-weight: 600; }
.iw-feedback-optionhint {
  color: var(--dsw-alias-label-secondary, #98a0ad);
  font-size: 12px;
}
.iw-feedback-arrow {
  flex: none;
  color: var(--dsw-alias-label-secondary, #98a0ad);
  font-size: 16px;
}
.iw-feedback-option:hover .iw-feedback-arrow { color: var(--dsw-alias-brand-primary, #5b9dff); }
.iw-feedback-footer {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
}
.iw-feedback-existing {
  color: var(--dsw-alias-brand-primary, #5b9dff);
  font-size: 12px;
  text-decoration: none;
}
.iw-feedback-existing:hover { text-decoration: underline; }
/* 变更日志：标题与底部固定，中间 markdown 正文单独滚动。 */
.iw-setup.iw-changelog {
  display: flex;
  flex-direction: column;
  width: min(760px, calc(100% - 48px));
  max-height: calc(100% - 64px);
  overflow: hidden;
}
.iw-changelog > .iw-setup-title { flex: none; }
.iw-changelog-body {
  flex: 1 1 auto;
  min-height: 0;
  overflow-y: auto;
  margin: 0 -10px;
  padding: 4px 10px 8px;
}
.iw-changelog-body .iw-float-md { font-size: 13px; line-height: 1.7; }
.iw-changelog-body .iw-float-md-h1 { margin: 20px 0 10px; font-size: 20px; }
.iw-changelog-body .iw-float-md-h2 { margin: 22px 0 8px; font-size: 18px; }
.iw-changelog-body .iw-float-md-h3 { margin: 12px 0 4px; font-size: 14px; }
.iw-changelog-body .iw-float-md-h:first-child,
.iw-changelog-body .iw-float-md-p:first-child { margin-top: 0; }
.iw-changelog-body .iw-float-md-p { margin: 8px 0; }
.iw-changelog-body .iw-float-md-list { margin: 6px 0; padding-left: 22px; }
.iw-changelog-body .iw-float-md-list li:not(:first-child) { margin-top: 8px; }
.iw-changelog-footer {
  display: flex;
  flex: none;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  margin-top: 12px;
}
/* 第一次进入时的语言选择：先选主语言，再给对应的安装引导。 */
.iw-setup-choose { margin: 2px 0 16px; }
.iw-setup-detected {
  margin: 2px 0 14px;
  padding: 10px 12px;
  border: 1px solid var(--dsw-alias-border-secondary, rgba(255, 255, 255, 0.1));
  border-radius: var(--dsw-radius-medium, 8px);
  background: var(--dsw-specific-menu, rgba(255, 255, 255, 0.03));
}
.iw-setup-detected.warn { border-color: rgba(224, 163, 92, 0.55); }
.iw-setup-detectedtitle { margin-bottom: 4px; font-size: 13px; font-weight: 600; }
.iw-setup-detecteddsh { margin-bottom: 6px; font-size: 12px; color: var(--dsw-alias-label-secondary, #98a0ad); }
.iw-setup-detectedlist { margin: 0; padding: 0; list-style: none; }
.iw-setup-detectedlist li {
  display: flex;
  gap: 8px;
  align-items: baseline;
  font-size: 12px;
  line-height: 1.7;
}
.iw-setup-detectedname { color: var(--dsw-alias-label-secondary, #98a0ad); }
.iw-setup-detectedver { font-variant-numeric: tabular-nums; }
.iw-setup-detectedhint { margin: 8px 0 0; font-size: 12px; color: #e0a35c; }
.iw-setup-choosetitle { margin-bottom: 4px; font-size: 13.5px; font-weight: 600; }
.iw-setup-choosehint { margin: 0 0 10px; color: var(--dsw-alias-label-secondary, #98a0ad); }
.iw-setup-select {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  width: 100%;
  max-width: 320px;
  padding: 5px 10px;
  border: 0.5px solid var(--dsw-alias-border-l2, rgba(255, 255, 255, 0.12));
  border-radius: var(--dsw-radius-sm, 6px);
  background: var(--dsw-alias-bg-layer-1, transparent);
  color: var(--dsw-alias-label-primary, inherit);
  font: inherit;
  font-size: 12.5px;
  text-align: left;
  cursor: pointer;
}
.iw-setup-select:hover { background: var(--dsw-alias-interactive-bg-hover, rgba(127, 127, 127, 0.14)); }
.iw-setup-select-value {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.iw-setup-select-caret {
  flex: 0 0 auto;
  width: 0;
  height: 0;
  border-left: 4px solid transparent;
  border-right: 4px solid transparent;
  border-top: 5px solid currentColor;
  opacity: 0.7;
}
/* 语言下拉：fixed 定位，避免被卡片的 overflow 裁掉。 */
.iw-setup-menu {
  position: fixed;
  z-index: 90;
  max-height: 320px;
  overflow: auto;
  padding: 4px;
  background: var(--dsw-alias-bg-layer-1, #1b1d22);
  border: 0.5px solid var(--dsw-alias-border-l1, rgba(255, 255, 255, 0.1));
  border-radius: var(--dsw-radius-md, 8px);
  box-shadow: var(--dsw-elevation-prominent, 0 18px 48px rgba(0, 0, 0, 0.45));
}
.iw-setup-option {
  display: block;
  width: 100%;
  padding: 5px 8px;
  border: 0;
  border-radius: var(--dsw-radius-sm, 4px);
  background: transparent;
  color: var(--dsw-alias-label-primary, inherit);
  font: inherit;
  font-size: 12.5px;
  text-align: left;
  cursor: pointer;
}
.iw-setup-option:hover { background: var(--dsw-alias-interactive-bg-hover, rgba(127, 127, 127, 0.14)); }
.iw-setup-option--on { color: var(--dsw-alias-brand-primary, #5b9dff); }
.iw-setup-note {
  margin: 0 0 12px;
  color: var(--dsw-alias-label-tertiary, #7b8492);
  font-size: 12px;
}

/* ---- colour theme switcher (bottom-right corner of the status bar) ----
   The palettes live in themes/*.css and only override the alias tokens these
   rules consume, so nothing here knows which theme is active. */
.iw-theme-host {
  position: relative;
  display: inline-flex;
  flex: 0 0 auto;
  align-items: center;
}
.iw-theme-button {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  height: 20px;
  padding: 0 6px;
  border: 1px solid transparent;
  border-radius: var(--dsw-radius-sm, 4px);
  background: transparent;
  color: var(--dsw-alias-label-secondary, #98a0ad);
  font: inherit;
  font-size: 11.5px;
  cursor: pointer;
}
.iw-theme-button:hover {
  background: var(--dsw-alias-interactive-bg-hover, rgba(127, 127, 127, 0.14));
  color: var(--dsw-alias-label-primary, #e6e8ec);
}
.iw-theme-button[aria-expanded="true"] {
  background: var(--dsw-alias-interactive-bg-hover, rgba(127, 127, 127, 0.14));
  border-color: var(--dsw-alias-border-l1, #2c3038);
}
.iw-theme-swatch {
  width: 11px;
  height: 11px;
  border-radius: 50%;
  background: linear-gradient(135deg, var(--dsw-alias-bg-base, #1b1d21) 50%, var(--dsw-alias-brand-primary, #4f8cff) 50%);
  box-shadow: inset 0 0 0 1px color-mix(in srgb, var(--dsw-alias-label-primary, #e6e8ec) 30%, transparent);
}
.iw-theme-pop {
  /* Anchored to the panel, not the status bar: the bar clips overflow, so the
     list would be cut off at the bottom edge. */
  position: absolute;
  right: 12px;
  bottom: 34px;
  width: 252px;
  max-height: min(62vh, 460px);
  overflow-y: auto;
  padding: 6px;
  box-sizing: border-box;
  border: 1px solid var(--dsw-alias-border-l1, #2c3038);
  border-radius: var(--dsw-radius-md, 8px);
  /* A solid surface: the menu token is translucent in some DSH themes, and the
     source would show through the list. */
  background: var(--dsw-alias-bg-layer-2, var(--dsw-specific-menu, #23262c));
  box-shadow: var(--dsw-elevation-prominent, 0 10px 28px rgba(0, 0, 0, 0.35));
  backdrop-filter: var(--dsw-menu-backdrop-filter, none);
  z-index: 30;
}
.iw-theme-title {
  padding: 5px 8px 7px;
  color: var(--dsw-alias-label-secondary, #98a0ad);
  font-size: 12.5px;
  font-weight: 500;
}
.iw-theme-group {
  padding: 9px 8px 5px;
  color: var(--dsw-alias-label-tertiary, #767f8c);
  font-size: 11.5px;
}
.iw-theme-row {
  display: flex;
  align-items: center;
  gap: 10px;
  width: 100%;
  height: 30px;
  padding: 0 8px;
  box-sizing: border-box;
  border: 0;
  border-radius: var(--dsw-radius-sm, 4px);
  background: transparent;
  color: var(--dsw-alias-label-primary, #e6e8ec);
  font: inherit;
  font-size: 13px;
  text-align: left;
  cursor: pointer;
}
.iw-theme-row:hover {
  background: var(--dsw-alias-interactive-bg-hover, rgba(127, 127, 127, 0.14));
}
.iw-theme-row--on {
  background: var(--dsw-alias-interactive-bg-hover, rgba(127, 127, 127, 0.14));
}
.iw-theme-name {
  flex: 1 1 auto;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.iw-theme-check {
  color: var(--dsw-alias-brand-primary, #4f8cff);
  font-size: 12px;
}
/* The dot is the palette's primary colour (set inline from IDE_THEMES.accent),
   so the list reads as colours instead of a row of black and white chips. */
.iw-theme-dot {
  width: 15px;
  height: 15px;
  flex: 0 0 auto;
  border-radius: 50%;
  box-shadow:
    inset 0 0 0 1px color-mix(in srgb, #000 22%, transparent),
    0 0 0 1px color-mix(in srgb, var(--dsw-alias-label-primary, #e6e8ec) 18%, transparent);
}
.iw-theme-row--on .iw-theme-dot {
  box-shadow:
    inset 0 0 0 1px color-mix(in srgb, #000 22%, transparent),
    0 0 0 2px color-mix(in srgb, var(--dsw-alias-brand-primary, #4f8cff) 70%, transparent);
}
.iw-theme-dot--follow { background: linear-gradient(135deg, #1b1d21 50%, #f3f4f6 50%); }

/* Full-size picture viewer over the card. */
.iw-float-viewer {
  position: absolute;
  inset: 0;
  z-index: 5;
  display: flex;
  flex-direction: column;
  gap: 8px;
  padding: 12px;
  border-radius: inherit;
  background: var(--dsw-alias-bg-layer-1, rgba(20, 21, 24, 0.97));
}
.iw-float-viewer-img {
  flex: 1 1 auto;
  min-height: 0;
  width: 100%;
  object-fit: contain;
  border-radius: 8px;
  background: rgba(0, 0, 0, 0.25);
}
.iw-float-viewer-bar { display: flex; align-items: center; gap: 8px; }
.iw-float-viewer-name { flex: 1 1 auto; font-size: 11.5px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }

/* Markdown files render as a document in the code view. */
.iw-md { display: flex; flex-direction: column; min-height: 0; flex: 1 1 auto; overflow-y: auto; padding: 6px 28px 28px; }
.iw-md-bar {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 4px 12px;
  border-bottom: 0.5px solid var(--dsw-alias-border-l2, rgba(255, 255, 255, 0.1));
  font-size: 12.5px;
  color: var(--dsw-alias-label-secondary, inherit);
}
.iw-md-bar { justify-content: flex-end; }
/* 预览跟随窗口宽度：固定 860px 会在宽窗口右侧留一大块空白（用户实测反馈）。 */
.iw-md-body { max-width: none; width: 100%; }
.iw-md-body .iw-float-md { font-size: 14px; line-height: 1.7; }
.iw-md-body .iw-float-md-h1 { font-size: 22px; margin: 18px 0 10px; }
.iw-md-body .iw-float-md-h2 { font-size: 18px; margin: 16px 0 8px; }
.iw-md-body .iw-float-md-h3 { font-size: 16px; margin: 14px 0 6px; }
.iw-md-body .iw-float-md-p { margin: 8px 0; }
.iw-md-body .iw-float-md-list { margin: 6px 0; padding-left: 22px; }
.iw-md-body .iw-float-md-table { font-size: 13px; }
.iw-md-body .iw-float-md-pre { font-size: 11px; }
${IDE_FONT_CSS}
/* ── Git 分支按钮与弹层（参照 IDEA 的 Git 部件）──────────────────── */
.iw-git {
  position: relative;
  display: inline-flex;
  align-items: center;
  min-width: 0;
}
.iw-git-btn {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  height: 24px;
  max-width: 320px;
  padding: 0 7px;
  border: 1px solid transparent;
  border-radius: 6px;
  background: transparent;
  color: var(--dsw-alias-label-secondary, #98a0ad);
  font: inherit;
  font-size: 12px;
  cursor: pointer;
  transition: background 90ms ease, color 90ms ease, border-color 90ms ease;
}
.iw-git-btn:hover,
.iw-git-btn.open {
  background: var(--dsw-alias-bg-layer-2, #2a2e35);
  color: var(--dsw-alias-label-primary, #e6e8ec);
}
.iw-git-btn:focus-visible {
  outline: 2px solid var(--dsw-alias-brand-primary, #5b9dff);
  outline-offset: 1px;
}
.iw-git-branch {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  font-weight: 500;
  color: var(--dsw-alias-label-primary, #e6e8ec);
}
.iw-git-sync {
  font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
  font-size: 10.5px;
  line-height: 1;
}
.iw-git-sync.up { color: var(--dsw-alias-brand-primary, #5b9dff); }
.iw-git-sync.down { color: var(--dsw-alias-state-business-primary, #61aefe); }
.iw-git-dirty {
  width: 6px;
  height: 6px;
  border-radius: 50%;
  background: var(--dsw-alias-state-warning-primary, #d9a13b);
  flex: 0 0 auto;
}

/* 分支徽标尾部的展开指示：告诉用户这里能点开菜单 */
.iw-git-caret {
  flex: 0 0 auto;
  width: 0;
  height: 0;
  margin-left: 5px;
  border-left: 4px solid transparent;
  border-right: 4px solid transparent;
  border-top: 5px solid currentColor;
  color: var(--dsw-alias-label-secondary, #98a0ad);
  transition: transform 120ms ease;
}
.iw-git-btn.open .iw-git-caret { transform: rotate(180deg); }
.iw-git-row-menu {
  flex: 0 0 18px;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  height: 18px;
  margin-right: -2px;
  color: var(--dsw-alias-label-caption, #8b93a1);
  font-size: 14px;
  pointer-events: none;
}
.iw-git-row:hover .iw-git-row-menu { color: var(--dsw-alias-label-primary, #e6e8ec); }
.iw-git-branchmenu {
  width: 340px;
  padding: 3px;
  box-sizing: border-box;
  background: var(--dsw-alias-bg-layer-1, #212429);
  border: 1px solid var(--dsw-alias-border-l2, #3a3f48);
  box-shadow: var(--dsw-elevation-prominent, 0 12px 32px rgba(0, 0, 0, .4));
}
.iw-git-branchmenu-head {
  padding: 5px 8px 4px;
  color: var(--dsw-alias-label-secondary, #98a0ad);
  font-size: 11px;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

/* 弹层本身复用 .iw-pop；这里只改宽度和内部排版。 */
.iw-git-pop {
  width: 460px;
  max-width: 94vw;
  /* 弹层贴着工具栏，用实色面板色而不是半透明的 overlay 色：后者在深色主题
     里是一块浅灰，和面板对不上（用户实测截图）。 */
  background: var(--dsw-alias-bg-layer-1, #212429);
}
.iw-git-search {
  display: flex;
  align-items: center;
  gap: 7px;
  flex: 0 0 auto;
  padding: 6px 10px;
  border-bottom: 1px solid var(--dsw-alias-border-l1, #2c3038);
  color: var(--dsw-alias-label-secondary, #98a0ad);
}
.iw-git-searchinput {
  flex: 1 1 auto;
  min-width: 0;
  border: 0;
  background: transparent;
  color: var(--dsw-alias-label-primary, #e6e8ec);
  font: inherit;
  font-size: 12.5px;
  outline: none;
}
.iw-git-searchinput::placeholder { color: var(--dsw-alias-label-caption, #8b93a1); }
.iw-git-busy {
  flex: 0 0 auto;
  font-size: 11px;
  color: var(--dsw-alias-brand-primary, #5b9dff);
}
.iw-git-body {
  flex: 1 1 auto;
  min-height: 0;
  overflow-x: hidden;
  overflow-y: auto;
  padding: 2px;
}
.iw-git-row {
  display: flex;
  align-items: center;
  gap: 6px;
  width: 100%;
  height: 24px;
  padding: 0 7px;
  box-sizing: border-box;
  border: 0;
  border-radius: 6px;
  background: transparent;
  color: var(--dsw-alias-label-primary, #e6e8ec);
  font: inherit;
  font-size: 12px;
  text-align: left;
  cursor: pointer;
}
.iw-git-row:hover,
.iw-git-row.active {
  background: var(--dsw-alias-bg-layer-3, #353638);
}
.iw-git-row.current { color: var(--dsw-alias-brand-primary, #5b9dff); }
.iw-git-row:disabled { cursor: default; opacity: 0.6; }
.iw-git-row--disabled {
  color: var(--dsw-alias-label-caption, #8b93a1);
  cursor: default;
}
.iw-git-row--disabled:hover { background: transparent; }
.iw-git-row--danger { color: var(--dsw-alias-state-error-primary, #e5646a); }
.iw-git-row-icon { display: inline-flex; flex: 0 0 auto; }
.iw-git-row-label {
  flex: 1 1 auto;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.iw-git-branch-sync {
  flex: 0 0 auto;
  display: inline-flex;
  align-items: center;
  gap: 4px;
  margin-left: 2px;
}
.iw-git-sync-badge {
  flex: 0 0 auto;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  min-width: 28px;
  height: 18px;
  padding: 0 7px;
  border-radius: 9px;
  border: 1px solid var(--dsw-alias-border-l2, #3a3f48);
  font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
  font-size: 10.5px;
  font-weight: 600;
  line-height: 1;
  box-sizing: border-box;
}
.iw-git-sync-badge.up {
  color: var(--dsw-alias-brand-primary, #5b9dff);
  border-color: color-mix(in srgb, var(--dsw-alias-brand-primary, #5b9dff) 34%, transparent);
  background: color-mix(in srgb, var(--dsw-alias-brand-primary, #5b9dff) 12%, transparent);
}
.iw-git-sync-badge.down {
  color: var(--dsw-alias-state-business-primary, #61aefe);
  border-color: color-mix(in srgb, var(--dsw-alias-state-business-primary, #61aefe) 34%, transparent);
  background: color-mix(in srgb, var(--dsw-alias-state-business-primary, #61aefe) 12%, transparent);
}
/* 提交行上的「有 N 个文件待提交」胶囊：和 ↑N / ↓N 同一套形状，颜色用提醒色。 */
.iw-git-sync-badge.changes {
  color: var(--dsw-alias-state-warning-primary, #d8a634);
  border-color: color-mix(in srgb, var(--dsw-alias-state-warning-primary, #d8a634) 34%, transparent);
  background: color-mix(in srgb, var(--dsw-alias-state-warning-primary, #d8a634) 12%, transparent);
}
.iw-git-row-detail {
  flex: 0 0 auto;
  max-width: 45%;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  color: var(--dsw-alias-label-secondary, #98a0ad);
  font-size: 11px;
}
.iw-git-tick {
  display: inline-flex;
  justify-content: center;
  flex: 0 0 12px;
  color: var(--dsw-alias-brand-primary, #5b9dff);
}
.iw-git-section { margin-top: 2px; }
.iw-git-group {
  padding: 5px 8px 2px;
  color: var(--dsw-alias-label-secondary, #98a0ad);
  font-size: 10.5px;
  letter-spacing: 0.03em;
}
.iw-git-empty {
  padding: 12px 10px;
  color: var(--dsw-alias-label-secondary, #98a0ad);
  font-size: 12px;
}
.iw-git-foot {
  display: flex;
  align-items: center;
  gap: 8px;
  flex: 0 0 auto;
  padding: 4px 8px;
  border-top: 1px solid var(--dsw-alias-border-l1, #2c3038);
  color: var(--dsw-alias-label-secondary, #98a0ad);
  font-size: 11.5px;
}
.iw-git-foot-repo {
  flex: 0 0 auto;
  font-weight: 600;
  color: var(--dsw-alias-label-primary, #e6e8ec);
}
.iw-git-foot-last {
  flex: 1 1 auto;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
  font-size: 10.5px;
}
.iw-git-iconbtn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 22px;
  height: 22px;
  flex: 0 0 auto;
  padding: 0;
  border: 0;
  border-radius: 5px;
  background: transparent;
  color: var(--dsw-alias-label-secondary, #98a0ad);
  cursor: pointer;
}
.iw-git-iconbtn:hover { background: var(--dsw-alias-bg-layer-2, #2a2e35); color: var(--dsw-alias-label-primary, #e6e8ec); }
.iw-git-iconbtn:disabled { opacity: 0.4; cursor: default; }

/* 对话框 */
.iw-overlay .iw-pop.iw-git-dialog {
  width: min(560px, 92vw);
  max-height: min(80vh, 720px);
  background: var(--dsw-alias-bg-layer-1, #212429);
}
.iw-git-dialog-sub {
  flex: 0 0 auto;
  padding: 8px 14px 0;
  color: var(--dsw-alias-label-secondary, #98a0ad);
  font-size: 11.5px;
}
.iw-git-dialog-body {
  flex: 1 1 auto;
  min-height: 0;
  overflow: auto;
  display: flex;
  flex-direction: column;
  gap: 9px;
  padding: 10px 14px;
}
.iw-git-dialog-actions {
  display: flex;
  align-items: center;
  justify-content: flex-end;
  gap: 8px;
  flex: 0 0 auto;
  padding: 9px 14px;
  border-top: 1px solid var(--dsw-alias-border-l1, #2c3038);
}
.iw-git-message {
  width: 100%;
  min-height: 84px;
  box-sizing: border-box;
  padding: 8px 10px;
  border: 1px solid var(--dsw-alias-border-l1, #2c3038);
  border-radius: 6px;
  background: var(--dsw-alias-bg-layer-1, #212429);
  color: var(--dsw-alias-label-primary, #e6e8ec);
  font: inherit;
  font-size: 12.5px;
  line-height: 1.5;
  resize: vertical;
  outline: none;
}
.iw-git-message:focus { border-color: var(--dsw-alias-brand-primary, #5b9dff); }
.iw-git-input {
  width: 100%;
  box-sizing: border-box;
  height: 30px;
  padding: 0 10px;
  border: 1px solid var(--dsw-alias-border-l1, #2c3038);
  border-radius: 6px;
  background: var(--dsw-alias-bg-layer-1, #212429);
  color: var(--dsw-alias-label-primary, #e6e8ec);
  font: inherit;
  font-size: 12.5px;
  outline: none;
}
.iw-git-input:focus { border-color: var(--dsw-alias-brand-primary, #5b9dff); }
.iw-git-check {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  color: var(--dsw-alias-label-secondary, #98a0ad);
  font-size: 12px;
  cursor: pointer;
}
.iw-git-files-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  color: var(--dsw-alias-label-secondary, #98a0ad);
  font-size: 11.5px;
}
.iw-git-filelist,
.iw-git-picklist {
  max-height: 210px;
  overflow: auto;
  border: 1px solid var(--dsw-alias-border-l1, #2c3038);
  border-radius: 6px;
  padding: 3px;
}
.iw-git-filerow {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 4px 7px;
  border-radius: 5px;
  color: var(--dsw-alias-label-primary, #e6e8ec);
  font-size: 12px;
  cursor: pointer;
}
.iw-git-filerow:hover { background: var(--dsw-alias-bg-layer-2, #2a2e35); }
.iw-git-filestatus {
  flex: 0 0 20px;
  color: var(--dsw-alias-state-warning-primary, #d9a13b);
  font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
  font-size: 10.5px;
}
.iw-git-filename {
  flex: 1 1 auto;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
  font-size: 11.5px;
}
.iw-git-note {
  color: var(--dsw-alias-label-secondary, #98a0ad);
  font-size: 12px;
}
.iw-git-choices {
  display: flex;
  align-items: center;
  gap: 16px;
}
.iw-git-choice {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  color: var(--dsw-alias-label-primary, #e6e8ec);
  font-size: 12px;
  cursor: pointer;
}
.iw-git-log {
  border: 1px solid var(--dsw-alias-border-l1, #2c3038);
  border-radius: 6px;
  max-height: 200px;
  overflow: auto;
}
.iw-git-log-row {
  display: flex;
  align-items: baseline;
  gap: 8px;
  padding: 5px 8px;
  border-bottom: 0.5px solid var(--dsw-alias-border-l1, rgba(255, 255, 255, 0.06));
  font-size: 11.5px;
}
.iw-git-log-row:last-child { border-bottom: 0; }
.iw-git-log-sha {
  flex: 0 0 auto;
  color: var(--dsw-alias-label-secondary, #98a0ad);
  font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
  font-size: 10.5px;
}
.iw-git-log-subject {
  flex: 1 1 auto;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  color: var(--dsw-alias-label-primary, #e6e8ec);
}
.iw-git-log-meta {
  flex: 0 0 auto;
  color: var(--dsw-alias-label-secondary, #98a0ad);
  font-size: 10.5px;
}
.iw-git-merge-done {
  display: flex;
  flex-direction: column;
  gap: 10px;
  padding: 6px 2px 4px;
}
.iw-git-merge-branch {
  display: flex;
  align-items: center;
  gap: 6px;
  color: var(--dsw-alias-label-primary, #e6e8ec);
  font-size: 13px;
}
.iw-git-merge-hint {
  color: var(--dsw-alias-label-secondary, #98a0ad);
  font-size: 12px;
  line-height: 1.65;
}
.iw-git-log-empty {
  padding: 10px;
  color: var(--dsw-alias-label-secondary, #98a0ad);
  font-size: 12px;
}
.iw-git-error {
  border-radius: 6px;
  border: 1px solid var(--dsw-alias-state-error-primary, #e5646a);
  background: color-mix(in srgb, var(--dsw-alias-state-error-primary, #e5646a) 12%, transparent);
  color: var(--dsw-alias-state-error-primary, #e5646a);
  font-size: 12px;
  padding: 7px 9px;
}
.iw-git-errortext { line-height: 1.45; }
.iw-git-output {
  margin: 6px 0 0;
  max-height: 150px;
  overflow: auto;
  white-space: pre-wrap;
  word-break: break-word;
  color: var(--dsw-alias-label-secondary, #98a0ad);
  font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
  font-size: 10.5px;
  line-height: 1.45;
}
/* ── 合并冲突：文件列表 + 三栏合并工具 ─────────────────────────── */
.iw-cf-filelist {
  display: flex;
  flex-direction: column;
  gap: 2px;
  max-height: 40vh;
  overflow: auto;
  padding: 3px;
  border: 1px solid var(--dsw-alias-border-l1, #2c3038);
  border-radius: 6px;
}
.iw-cf-file {
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 7px 9px;
  border-radius: 5px;
  cursor: pointer;
  outline: none;
}
.iw-cf-file:hover,
.iw-cf-file.active {
  background: var(--dsw-alias-bg-layer-2, #2a2e35);
}
.iw-cf-file:focus-visible { box-shadow: 0 0 0 1px var(--dsw-alias-brand-primary, #5b9dff) inset; }
.iw-cf-status {
  flex: 0 0 auto;
  padding: 0 6px;
  height: 17px;
  line-height: 17px;
  border-radius: 4px;
  background: color-mix(in srgb, var(--dsw-alias-state-warning-primary, #d9a13b) 18%, transparent);
  color: var(--dsw-alias-state-warning-primary, #d9a13b);
  font-size: 10.5px;
}
.iw-cf-path {
  flex: 1 1 auto;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
  font-size: 12px;
}
.iw-cf-hint { flex: 0 0 auto; color: var(--dsw-alias-label-secondary, #98a0ad); font-size: 10.5px; }
.iw-cf-done,
.iw-cf-message,
.iw-cf-loading {
  padding: 12px;
  color: var(--dsw-alias-label-secondary, #98a0ad);
  font-size: 12px;
  line-height: 1.5;
}

/* 三栏工具：占满对话框，三列各自滚动 */
.iw-overlay .iw-pop.iw-conflict-editor {
  width: min(1500px, 96vw);
  height: min(88vh, 900px);
  max-height: 88vh;
}
.iw-conflict-editor .iw-pop-name {
  max-width: 78%;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.iw-cf-body {
  flex: 1 1 auto;
  min-height: 0;
  display: flex;
  flex-direction: column;
  padding: 0;
  overflow: hidden;
}
.iw-cf-bar {
  display: flex;
  align-items: center;
  gap: 6px;
  flex: 0 0 auto;
  height: 34px;
  padding: 0 10px;
  border-bottom: 1px solid var(--dsw-alias-border-l1, #2c3038);
  color: var(--dsw-alias-label-secondary, #98a0ad);
  font-size: 11.5px;
}
.iw-cf-position { font-family: ui-monospace, SFMono-Regular, Menlo, monospace; }
.iw-cf-bar-spacer { flex: 1 1 auto; }
.iw-cf-panes-wrap {
  position: relative;
  flex: 1 1 auto;
  min-height: 0;
  display: flex;
}
.iw-cf-panes-wrap > .iw-cf-panes { flex: 1 1 auto; min-width: 0; }
/* 来源连线：画在三栏之上，只做视觉提示，不接收鼠标 */
.iw-cf-links {
  position: absolute;
  inset: 0;
  z-index: 8;
  width: 100%;
  height: 100%;
  overflow: visible;
  pointer-events: none;
}
.iw-cf-link {
  fill: none;
  stroke: var(--dsw-alias-state-error-primary, #e06c75);
  stroke-width: 1;
  stroke-linecap: round;
  stroke-linejoin: round;
  opacity: 0.55;
  vector-effect: non-scaling-stroke;
}
/* IDEA 风格：已接受冲突的来源框用淡化虚线，不再盖住代码 */
.iw-cf-frame {
  fill: none;
  stroke: var(--dsw-alias-state-error-primary, #e06c75);
  stroke-width: 1;
  stroke-dasharray: 3 3;
  opacity: 0.55;
  vector-effect: non-scaling-stroke;
}
.iw-cf-panes {
  flex: 1 1 auto;
  min-height: 0;
  display: grid;
  grid-template-columns: 1fr 1.2fr 1fr;
  background: var(--dsw-alias-border-l1, #2c3038);
  gap: 1px;
}
.iw-cf-pane {
  min-width: 0;
  min-height: 0;
  display: flex;
  flex-direction: column;
  background: var(--dsw-alias-bg-base, #1b1d21);
}
.iw-cf-pane-head {
  flex: 0 0 auto;
  padding: 5px 10px;
  border-bottom: 1px solid var(--dsw-alias-border-l1, #2c3038);
  background: var(--dsw-specific-sidebar-fill, var(--dsw-alias-bg-layer-1, #212429));
  color: var(--dsw-alias-label-secondary, #98a0ad);
  font-size: 11.5px;
}
.iw-cf-pane-body {
  position: relative;
  flex: 1 1 auto;
  min-height: 0;
  display: flex;
  overflow: hidden;
}
.iw-cf-code-scroll {
  flex: 1 1 auto;
  min-width: 0;
  overflow: auto;
  padding: 4px 0;
  font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
  font-size: 11.5px;
  line-height: 18px;
}
.iw-cf-gutter-column {
  flex: 0 0 52px;
  min-height: 0;
  overflow: hidden;
  padding: 4px 0;
  background: var(--dsw-alias-bg-layer-1, #212429);
}
.iw-cf-pane.result .iw-cf-pane-body { padding: 4px 6px; }
.iw-cf-line {
  position: relative;
  min-width: max-content;
  min-height: 18px;
  white-space: pre;
}
.iw-cf-ln {
  flex: 0 0 42px;
  padding-right: 8px;
  text-align: right;
  color: var(--dsw-alias-label-caption, #8b93a1);
  font-size: 10px;
  user-select: none;
}
.iw-cf-code { white-space: pre; }
/* 以共同祖先为基线：新增绿、删除红、修改蓝 */
.iw-cf-line.added {
  background: color-mix(in srgb, var(--dsw-alias-state-success-primary, #50a14f) 14%, transparent);
  box-shadow: inset 2px 0 0 var(--dsw-alias-state-success-primary, #50a14f);
}
.iw-cf-line.modified {
  background: color-mix(in srgb, var(--dsw-alias-state-business-primary, #61aefe) 14%, transparent);
  box-shadow: inset 2px 0 0 var(--dsw-alias-state-business-primary, #61aefe);
}
/* 未解决冲突：整块红底；处理过（conflictSides 有记录）后不再加这个类 */
.iw-cf-line.conflict {
  background: color-mix(in srgb, var(--dsw-alias-state-error-primary, #e06c75) 16%, transparent);
}
/* 红色标记放在靠结果的这一侧，和 >> / << 按钮同一边 */
.iw-cf-line.side-ours.conflict { box-shadow: inset -2px 0 0 var(--dsw-alias-state-error-primary, #e06c75); }
.iw-cf-line.side-theirs.conflict { box-shadow: inset 2px 0 0 var(--dsw-alias-state-error-primary, #e06c75); }
.iw-cf-line.conflict .iw-cf-ln { color: var(--dsw-alias-state-error-primary, #e06c75); }
.iw-cf-gutter-line.conflict .iw-cf-gutter { background: transparent; }
/* 本地 » 在右、远程 « 在左，都朝向中间的结果栏 */
/* 结果栏：base 初始的可编辑编辑器；textarea 透明，语法/冲突底色画在 pre 上 */
.iw-cf-result-wrap {
  flex: 1 1 auto;
  min-height: 0;
  display: grid;
  grid-template-columns: 42px minmax(0, 1fr);
  overflow: hidden;
}
.iw-cf-result-gutter {
  overflow: hidden;
  padding: 4px 0;
  border-right: 1px solid var(--dsw-alias-border-l1, #2c3038);
  background: var(--dsw-alias-bg-base, #1b1d21);
}
.iw-cf-result-ln {
  height: 18px;
  padding-right: 8px;
  color: var(--dsw-alias-label-caption, #8b93a1);
  font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
  font-size: 10px;
  line-height: 18px;
  text-align: right;
  user-select: none;
}
.iw-cf-result-ln.conflict { color: var(--dsw-alias-state-error-primary, #e06c75); }
.iw-cf-result-editor {
  position: relative;
  min-width: 0;
  min-height: 0;
  overflow: hidden;
}
.iw-cf-result-highlight,
.iw-cf-result-input {
  position: absolute;
  inset: 0;
  margin: 0;
  padding: 4px 8px;
  border: 0;
  font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
  font-size: 11.5px;
  line-height: 18px;
  tab-size: 4;
  white-space: pre;
}
.iw-cf-result-highlight {
  overflow: hidden;
  pointer-events: none;
  color: var(--dsw-alias-label-primary, #e6e8ec);
}
.iw-cf-result-input {
  width: 100%;
  height: 100%;
  resize: none;
  overflow: auto;
  outline: none;
  background: transparent;
  color: transparent;
  caret-color: var(--dsw-alias-label-primary, #e6e8ec);
}
.iw-cf-result-input::selection { background: color-mix(in srgb, var(--dsw-alias-brand-primary, #5b9dff) 32%, transparent); }
.iw-cf-result-line { height: 18px; white-space: pre; }
.iw-cf-result-line.added {
  background: color-mix(in srgb, var(--dsw-alias-state-success-primary, #50a14f) 14%, transparent);
  box-shadow: inset 2px 0 0 var(--dsw-alias-state-success-primary, #50a14f);
}
.iw-cf-result-line.modified {
  background: color-mix(in srgb, var(--dsw-alias-state-business-primary, #61aefe) 14%, transparent);
  box-shadow: inset 2px 0 0 var(--dsw-alias-state-business-primary, #61aefe);
}
.iw-cf-result-line.conflict {
  background: color-mix(in srgb, var(--dsw-alias-state-error-primary, #e06c75) 16%, transparent);
  box-shadow: inset 2px 0 0 var(--dsw-alias-state-error-primary, #e06c75);
}
.iw-cf-result-head { display: flex; align-items: center; gap: 8px; }
.iw-cf-result-dirty { color: var(--dsw-alias-state-warning-primary, #d9a13b); font-size: 11px; }
.iw-cf-result-restore {
  margin-left: auto;
  height: 20px;
  padding: 0 6px;
  border: 1px solid var(--dsw-alias-border-l1, #2c3038);
  border-radius: 4px;
  background: transparent;
  color: var(--dsw-alias-label-secondary, #98a0ad);
  font: inherit;
  font-size: 11px;
  cursor: pointer;
}
.iw-cf-result-restore:hover:not(:disabled) { color: var(--dsw-alias-label-primary, #e6e8ec); background: var(--dsw-alias-bg-layer-2, #2a2e35); }
.iw-cf-result-restore:disabled { opacity: .4; cursor: default; }
.iw-cf-toolbar-btn { height: 22px; padding: 0 8px; font-size: 11.5px; }

/* 行号与操作按钮是独立固定列，不随代码横向滚动；
   代码列自己横向滚动，长行保持单行。 */
.iw-cf-gutter-line {
  height: 18px;
  display: flex;
  align-items: center;
  padding: 0 2px;
  box-sizing: border-box;
  background: var(--dsw-alias-bg-layer-1, #212429);
}
.iw-cf-gutter-line.conflict { background: color-mix(in srgb, var(--dsw-alias-state-error-primary, #e06c75) 16%, var(--dsw-alias-bg-layer-1, #212429)); }
.iw-cf-gutter {
  display: flex;
  align-items: center;
  gap: 2px;
  height: 18px;
  width: 100%;
  min-width: 0;
  padding: 0;
  box-sizing: border-box;
}
.iw-cf-gutter-line .iw-cf-gutter { justify-content: flex-start; }
.iw-cf-gutter-line.side-ours .iw-cf-gutter { justify-content: flex-end; }
.iw-cf-gutter-line.side-theirs .iw-cf-gutter { justify-content: flex-start; }
.iw-cf-gutter .iw-cf-ln {
  flex: 0 0 auto;
  min-width: 12px;
  padding: 0;
  text-align: center;
}
.iw-cf-gutter .iw-cf-take { min-width: 18px; padding: 0 2px; }
.iw-cf-gutter .iw-cf-drop { min-width: 14px; padding: 0 2px; }
.iw-cf-gutter .iw-cf-undo { min-width: 20px; padding: 0 2px; }
.iw-cf-take,
.iw-cf-drop,
.iw-cf-undo {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  height: 18px;
  padding: 0 4px;
  border: 1px solid transparent;
  border-radius: 4px;
  background: transparent;
  color: var(--dsw-alias-label-secondary, #98a0ad);
  font: inherit;
  font-size: 12px;
  line-height: 1;
  cursor: pointer;
  transition: background 90ms ease, color 90ms ease, border-color 90ms ease;
}
.iw-cf-take { min-width: 22px; }
.iw-cf-drop { min-width: 18px; }
.iw-cf-undo {
  min-width: 22px;
  color: var(--dsw-alias-brand-primary, #5b9dff);
  background: color-mix(in srgb, var(--dsw-alias-brand-primary, #5b9dff) 14%, transparent);
}
.iw-cf-take:hover,
.iw-cf-drop:hover {
  background: var(--dsw-alias-bg-layer-2, #2a2e35);
  color: var(--dsw-alias-label-primary, #e6e8ec);
}
.iw-cf-undo:hover {
  background: color-mix(in srgb, var(--dsw-alias-brand-primary, #5b9dff) 22%, transparent);
  color: var(--dsw-alias-label-primary, #e6e8ec);
}
.iw-cf-take.on {
  background: color-mix(in srgb, var(--dsw-alias-brand-primary, #5b9dff) 16%, transparent);
  color: var(--dsw-alias-brand-primary, #5b9dff);
}
.iw-cf-take:focus-visible,
.iw-cf-drop:focus-visible {
  outline: 1px solid var(--dsw-alias-brand-primary, #5b9dff);
  outline-offset: 1px;
}
.iw-cf-placeholder {
  display: flex;
  align-items: baseline;
  padding: 2px 8px 2px 0;
  color: var(--dsw-alias-state-warning-primary, #d9a13b);
  font-size: 11.5px;
  line-height: 18px;
  white-space: normal;
}
.iw-cf-placeholder-text { flex: 1 1 auto; min-width: 0; }
.iw-cf-excluded {
  padding: 2px 8px;
  color: var(--dsw-alias-label-caption, #8b93a1);
  font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
  font-size: 10.5px;
  line-height: 18px;
  white-space: normal;
}
.iw-cf-orphans {
  flex: 0 0 auto;
  padding: 4px 6px;
  border-bottom: 1px solid var(--dsw-alias-border-l1, #2c3038);
  background: var(--dsw-alias-bg-layer-1, #212429);
}
.iw-cf-orphan {
  display: flex;
  align-items: center;
  gap: 4px;
  min-height: 18px;
}
.iw-cf-orphan.conflict { background: color-mix(in srgb, var(--dsw-alias-state-error-primary, #e06c75) 10%, transparent); }
.iw-cf-orphan-label {
  color: var(--dsw-alias-label-secondary, #98a0ad);
  font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
  font-size: 10.5px;
}
.iw-cf-bar-hint {
  margin-left: 4px;
  color: var(--dsw-alias-label-caption, #8b93a1);
  font-size: 10.5px;
}
.iw-cf-empty {
  padding: 14px;
  color: var(--dsw-alias-label-secondary, #98a0ad);
  font-family: inherit;
}
.iw-cf-card {
  margin: 5px 2px;
  border: 1px solid color-mix(in srgb, var(--dsw-alias-state-warning-primary, #d9a13b) 55%, transparent);
  border-radius: 8px;
  background: var(--dsw-alias-bg-layer-1, #212429);
  overflow: hidden;
}
.iw-cf-card.current {
  border-color: var(--dsw-alias-brand-primary, #5b9dff);
  box-shadow: 0 0 0 1px var(--dsw-alias-brand-primary, #5b9dff) inset;
}
.iw-cf-card-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  padding: 5px 9px;
  background: color-mix(in srgb, var(--dsw-alias-state-warning-primary, #d9a13b) 14%, transparent);
  font-size: 11.5px;
}
.iw-cf-card-title { font-weight: 600; }
.iw-cf-card-lines { color: var(--dsw-alias-label-secondary, #98a0ad); font-size: 10.5px; }
.iw-cf-versions {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 1px;
  background: var(--dsw-alias-border-l1, #2c3038);
}
.iw-cf-version {
  min-width: 0;
  padding: 6px 8px;
  background: var(--dsw-alias-bg-layer-1, #212429);
}
.iw-cf-version.chosen {
  background: color-mix(in srgb, var(--dsw-alias-brand-primary, #5b9dff) 12%, var(--dsw-alias-bg-layer-1, #212429));
  box-shadow: inset 0 0 0 1px var(--dsw-alias-brand-primary, #5b9dff);
}
.iw-cf-version-label {
  margin-bottom: 3px;
  color: var(--dsw-alias-label-secondary, #98a0ad);
  font-size: 10.5px;
}
.iw-cf-version-code {
  margin: 0;
  max-height: 160px;
  overflow: auto;
  white-space: pre-wrap;
  word-break: break-word;
  font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
  font-size: 11px;
  line-height: 1.5;
  color: var(--dsw-alias-label-primary, #e6e8ec);
}
.iw-cf-card-actions {
  display: flex;
  justify-content: flex-end;
  gap: 6px;
  padding: 6px 8px;
  border-top: 1px solid var(--dsw-alias-border-l1, #2c3038);
}


/* ── Git 窗口（代码工作区底部） ─────────────────────────────────── */
.iw-gw {
  --iw-gw-font-size: var(--iw-code-font-size, 12.5px);
  --iw-gw-line-height: var(--iw-code-line-height, 20px);
  position: relative;
  flex: 0 0 auto;
  min-height: 140px;
  max-height: 55vh;
  display: flex;
  flex-direction: column;
  border-top: 1px solid var(--dsw-alias-border-l1, #2c3038);
  background: var(--dsw-alias-bg-layer-1, #212429);
  font-family: var(--iw-font-mono, ui-monospace, SFMono-Regular, Menlo, monospace);
  font-size: var(--iw-gw-font-size);
  line-height: 1.45;
  overflow: hidden;
}
.iw-gw-resizer {
  position: absolute;
  z-index: 5;
  top: 0;
  left: 0;
  right: 0;
  height: 5px;
  cursor: row-resize;
}
.iw-gw-resizer:hover { background: var(--dsw-alias-brand-primary, #5b9dff); opacity: .55; }
.iw-gw-head {
  flex: 0 0 auto;
  min-height: 34px;
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 8px;
  padding: 3px 8px;
  box-sizing: border-box;
  border-bottom: 1px solid var(--dsw-alias-border-l1, #2c3038);
  min-width: 0;
}
.iw-gw-title {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  color: var(--dsw-alias-label-primary, #e6e8ec);
  font-size: var(--iw-gw-font-size);
  font-weight: 600;
  flex: 0 0 auto;
}
.iw-gw-current {
  color: var(--dsw-alias-label-secondary, #98a0ad);
  font-weight: 400;
  font-size: var(--iw-gw-font-size);
  max-width: 180px;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.iw-gw-filterchip {
  min-height: 20px;
  max-width: 150px;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  padding: 0 7px;
  border: 1px solid var(--dsw-alias-border-l1, #2c3038);
  border-radius: 9px;
  background: var(--dsw-alias-bg-base, #1b1d21);
  color: var(--dsw-alias-label-secondary, #98a0ad);
  font: inherit;
  font-size: calc(var(--iw-gw-font-size) - 2px);
  cursor: pointer;
}
.iw-gw-filterchip:hover { color: var(--dsw-alias-label-primary, #e6e8ec); border-color: var(--dsw-alias-brand-primary, #5b9dff); }
.iw-gw-menu {
  z-index: 90;
  min-width: 176px;
  font-family: var(--iw-font-mono, ui-monospace, SFMono-Regular, Menlo, monospace);
  font-size: var(--iw-gw-font-size);
}
.iw-gw-menu .iw-menu-item {
  height: 27px;
  line-height: 27px;
  font-size: var(--iw-gw-font-size);
}
.iw-gw-menu .iw-menu-item:disabled { opacity: .4; cursor: default; }
.iw-gw-menu .iw-menu-item:disabled:hover { background: transparent; }
.iw-gw-menu .iw-menu-item.danger { color: var(--dsw-alias-state-error-primary, #e06c75); }
.iw-gw-spacer { flex: 1 1 auto; min-width: 4px; }
.iw-gw-filter {
  width: 132px;
  min-height: 24px;
  height: auto;
  padding: 3px 7px;
  box-sizing: border-box;
  border: 1px solid var(--dsw-alias-border-l1, #2c3038);
  border-radius: 4px;
  background: var(--dsw-alias-bg-base, #1b1d21);
  color: var(--dsw-alias-label-primary, #e6e8ec);
  font: inherit;
  font-size: var(--iw-gw-font-size);
  outline: none;
}
.iw-gw-filter:focus { border-color: var(--dsw-alias-brand-primary, #5b9dff); }
.iw-gw-icon {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 24px;
  height: 24px;
  border: 0;
  border-radius: 4px;
  background: transparent;
  color: var(--dsw-alias-label-secondary, #98a0ad);
  cursor: pointer;
}
.iw-gw-icon:hover { background: var(--dsw-alias-bg-layer-2, #2a2e35); color: var(--dsw-alias-label-primary, #e6e8ec); }
/* 操作结果条：就在标题右边那块空白里，占用 spacer 的位置（不额外占一行）。
   最多两行——成功的句子通常一行放得下，失败的 git 原文截断后 hover 看全文。 */
.iw-gw-flash {
  flex: 1 1 auto;
  min-width: 0;
  display: -webkit-box;
  -webkit-line-clamp: 2;
  -webkit-box-orient: vertical;
  overflow: hidden;
  padding: 2px 8px;
  border: 1px solid var(--dsw-alias-border-l1, #2c3038);
  border-radius: var(--dsw-radius-2, 6px);
  background: var(--dsw-alias-bg-layer-2, #2a2e35);
  color: var(--dsw-alias-label-secondary, #98a0ad);
  font-size: calc(var(--iw-gw-font-size) - 1px);
  line-height: 1.5;
  overflow-wrap: anywhere;
}
.iw-gw-flash.success {
  border-color: color-mix(in srgb, var(--dsw-alias-state-success-primary, #2fa79a) 55%, transparent);
  color: var(--dsw-alias-state-success-primary, #2fa79a);
}
.iw-gw-flash.error {
  border-color: color-mix(in srgb, var(--dsw-alias-state-error-primary, #e5484d) 55%, transparent);
  color: var(--dsw-alias-state-error-primary, #e5484d);
}
.iw-gw-flash.warning {
  border-color: color-mix(in srgb, var(--dsw-alias-state-warning-primary, #d8a634) 55%, transparent);
  color: var(--dsw-alias-state-warning-primary, #d8a634);
}
/* 已脱离：图标亮起来，告诉用户再点一次是收回来。 */
.iw-gw-icon.on {
  background: var(--dsw-alias-bg-layer-2, #2a2e35);
  color: var(--dsw-alias-brand-primary, #5b9dff);
}
.iw-gw-body { flex: 1 1 auto; min-height: 0; display: flex; }
.iw-gw-branches {
  flex: 0 0 min(var(--iw-gw-left, 210px), 42%);
  min-height: 0;
  display: flex;
  flex-direction: column;
  border-right: 1px solid var(--dsw-alias-border-l1, #2c3038);
  background: color-mix(in srgb, var(--dsw-alias-bg-layer-1, #212429) 80%, var(--dsw-alias-bg-base, #1b1d21));
}
.iw-gw-branches-head {
  flex: 0 0 26px;
  display: flex;
  align-items: center;
  padding: 0 9px;
  color: var(--dsw-alias-label-secondary, #98a0ad);
  font-size: calc(var(--iw-gw-font-size) - 1px);
  text-transform: uppercase;
  letter-spacing: .04em;
}
.iw-gw-branch-scroll { flex: 1 1 auto; min-height: 0; overflow: auto; padding: 0 4px 6px; }
.iw-gw-group {
  height: max(24px, calc(var(--iw-gw-line-height) + 4px));
  display: flex;
  align-items: center;
  padding: 0 6px;
  color: var(--dsw-alias-label-secondary, #98a0ad);
  font-size: calc(var(--iw-gw-font-size) - 1px);
  cursor: pointer;
  user-select: none;
}
.iw-gw-branch {
  height: max(23px, calc(var(--iw-gw-line-height) + 4px));
  display: flex;
  align-items: center;
  gap: 4px;
  padding: 0 7px;
  border-radius: 4px;
  color: var(--dsw-alias-label-primary, #e6e8ec);
  font-size: var(--iw-gw-font-size);
  cursor: pointer;
  white-space: nowrap;
}
.iw-gw-branch:hover { background: var(--dsw-alias-bg-layer-2, #2a2e35); }
.iw-gw-branch.active { background: color-mix(in srgb, var(--dsw-alias-brand-primary, #5b9dff) 16%, transparent); }
.iw-gw-branch.current { font-weight: 600; }
.iw-gw-tick { width: 12px; flex: 0 0 12px; color: var(--dsw-alias-brand-primary, #5b9dff); display: inline-flex; }
.iw-gw-branch-name { flex: 1 1 auto; min-width: 0; overflow: hidden; text-overflow: ellipsis; }
.iw-gw-sync { font-family: var(--iw-font-mono, ui-monospace, SFMono-Regular, Menlo, monospace); font-size: calc(var(--iw-gw-font-size) - 2px); flex: 0 0 auto; }
.iw-gw-sync.up { color: var(--dsw-alias-brand-primary, #5b9dff); }
.iw-gw-sync.down { color: var(--dsw-alias-state-business-primary, #61aefe); }
.iw-gw-split {
  flex: 0 0 6px;
  margin: 0 -3px;
  position: relative;
  z-index: 3;
  cursor: col-resize;
  background: transparent;
}
.iw-gw-split:hover { background: var(--dsw-alias-brand-primary, #5b9dff); opacity: .55; }
.iw-gw-log { flex: 1 1 auto; min-width: 0; display: flex; flex-direction: column; }
.iw-gw-log-head, .iw-gw-row {
  display: grid;
  grid-template-columns: var(--iw-gw-graph, 26px) minmax(0, 1fr) 110px 62px;
  align-items: center;
  column-gap: 4px;
  padding: 0 8px;
  box-sizing: border-box;
}
.iw-gw-log-head {
  flex: 0 0 max(26px, calc(var(--iw-gw-line-height) + 6px));
  color: var(--dsw-alias-label-secondary, #98a0ad);
  font-size: calc(var(--iw-gw-font-size) - 1px);
  border-bottom: 1px solid var(--dsw-alias-border-l1, #2c3038);
}
.iw-gw-log-scroll { flex: 1 1 auto; min-height: 0; overflow: auto; }
.iw-gw-row {
  height: max(24px, calc(var(--iw-gw-line-height) + 4px));
  color: var(--dsw-alias-label-primary, #e6e8ec);
  font-size: var(--iw-gw-font-size);
  cursor: default;
  min-width: 0;
}
.iw-gw-row:hover { background: var(--dsw-alias-bg-layer-2, #2a2e35); }
.iw-gw-row.active { background: color-mix(in srgb, var(--dsw-alias-brand-primary, #5b9dff) 18%, transparent); }
.iw-gw-graphcell { display: flex; align-items: center; overflow: hidden; }
.iw-gw-graph { flex: 0 0 auto; display: block; }
.iw-gw-dot { width: 8px; height: 8px; margin-left: 6px; border-radius: 2px; background: #5fb85f; }
.iw-gw-subject { min-width: 0; display: flex; align-items: center; gap: 5px; overflow: hidden; white-space: nowrap; }
.iw-gw-subject > span:last-child { overflow: hidden; text-overflow: ellipsis; }
.iw-gw-ref {
  flex: 0 0 auto;
  max-width: 110px;
  overflow: hidden;
  text-overflow: ellipsis;
  padding: 0 4px;
  border-radius: 3px;
  background: color-mix(in srgb, var(--dsw-alias-brand-primary, #5b9dff) 13%, transparent);
  color: var(--dsw-alias-brand-primary, #5b9dff);
  font-size: calc(var(--iw-gw-font-size) - 3px);
  line-height: 15px;
}
.iw-gw-ref.remote { color: var(--dsw-alias-label-secondary, #98a0ad); background: var(--dsw-alias-bg-layer-3, #30343c); }
.iw-gw-ref.head { color: var(--dsw-alias-state-success-primary, #5fb85f); background: color-mix(in srgb, #5fb85f 13%, transparent); }
.iw-gw-author, .iw-gw-date {
  color: var(--dsw-alias-label-secondary, #98a0ad);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  font-size: calc(var(--iw-gw-font-size) - 1px);
}
.iw-gw-empty { padding: 16px 10px; color: var(--dsw-alias-label-secondary, #98a0ad); font-size: var(--iw-gw-font-size); text-align: center; }
.iw-gw-more {
  display: block;
  margin: 6px auto;
  height: 24px;
  padding: 0 10px;
  border: 1px solid var(--dsw-alias-border-l1, #2c3038);
  border-radius: 4px;
  background: transparent;
  color: var(--dsw-alias-label-secondary, #98a0ad);
  font: inherit;
  font-size: var(--iw-gw-font-size);
  cursor: pointer;
}
.iw-gw-more:hover { color: var(--dsw-alias-label-primary, #e6e8ec); border-color: var(--dsw-alias-border-l2, #3a3f48); }
.iw-gw-detail {
  flex: 0 0 min(var(--iw-gw-right, 318px), 48%);
  min-width: 0;
  min-height: 0;
  overflow: auto;
  border-left: 1px solid var(--dsw-alias-border-l1, #2c3038);
  padding: 9px 10px;
  box-sizing: border-box;
}
.iw-gw-detail-head {
  color: var(--dsw-alias-label-primary, #e6e8ec);
  font-size: var(--iw-gw-font-size);
  font-weight: 600;
  line-height: 1.45;
  word-break: break-word;
}
.iw-gw-detail-meta {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 6px;
  margin-top: 4px;
  color: var(--dsw-alias-label-secondary, #98a0ad);
  font-size: calc(var(--iw-gw-font-size) - 1px);
}
.iw-gw-hash { font-family: var(--iw-font-mono, ui-monospace, SFMono-Regular, Menlo, monospace); cursor: pointer; color: var(--dsw-alias-brand-primary, #5b9dff); }
.iw-gw-message {
  margin-top: 8px;
  padding: 6px 7px;
  border-radius: 4px;
  background: var(--dsw-alias-bg-base, #1b1d21);
  color: var(--dsw-alias-label-secondary, #98a0ad);
  font-size: calc(var(--iw-gw-font-size) - 1px);
  line-height: 1.55;
  white-space: pre-wrap;
  max-height: 82px;
  overflow: auto;
}
.iw-gw-files-head {
  margin: 10px 0 4px;
  color: var(--dsw-alias-label-secondary, #98a0ad);
  font-size: calc(var(--iw-gw-font-size) - 1px);
}
.iw-gw-files { display: flex; flex-direction: column; gap: 1px; }
.iw-gw-file {
  display: flex;
  align-items: center;
  gap: 6px;
  height: max(23px, calc(var(--iw-gw-line-height) + 4px));
  padding: 0 5px;
  border-radius: 3px;
  color: var(--dsw-alias-label-primary, #e6e8ec);
  font-size: var(--iw-gw-font-size);
  cursor: pointer;
  white-space: nowrap;
}
.iw-gw-file:hover { background: var(--dsw-alias-bg-layer-2, #2a2e35); }
.iw-gw-status { flex: 0 0 12px; font-family: var(--iw-font-mono, ui-monospace, SFMono-Regular, Menlo, monospace); font-weight: 600; font-size: calc(var(--iw-gw-font-size) - 2px); }
.iw-gw-file-name { flex: 1 1 auto; min-width: 0; overflow: hidden; text-overflow: ellipsis; }
.iw-gw-add { color: #5fb85f; font-size: calc(var(--iw-gw-font-size) - 2px); }
.iw-gw-del { color: #e0725e; font-size: calc(var(--iw-gw-font-size) - 2px); }

/* ── 脱离后的 Git 窗口：贴着窗口底边的常驻条 ───────────────────────
   挂在 shell.overlay 上，左右拉满、底边对齐，形状和停靠时一样，只是不再
   属于代码工作区：切到对话、数据窗口或别的面板，它都还在同一个位置。
   z-index 55 位于面板之上、悬浮卡（60）与各种弹层（90）之下。 */
/* 主题作用域：底栏与它补的弹层都从这里继承工作区的配色变量。
   display: contents 让它不产生盒子，不参与 shell.overlay 的布局。

   字号 / 行高直接用 idePublishFont 发布在 :root 上的那一份
   （--iw-font-size / --iw-font-line-height，后者已经是算好的像素值），
   这里只把名字映射成 .iw-gw 认识的两个变量——不在 JS 里重算，设置一改就跟着变。 */
.iw-gw-shell {
  display: contents;
  --iw-code-font-size: var(--iw-font-size, 12.5px);
  --iw-code-line-height: var(--iw-font-line-height, 20px);
}
.iw-gw-bar {
  position: fixed;
  left: 0;
  right: 0;
  bottom: 0;
  z-index: 55;
  display: flex;
  flex-direction: column;
  box-sizing: border-box;
  background: var(--dsw-alias-bg-layer-1, #212429);
  /* 只往上投一点影，说明它是压在页面之上的一层；左右和底部不描边。 */
  box-shadow: 0 -10px 24px rgba(0, 0, 0, 0.16);
}
/* 铺满这条底栏：高度由外层给，停靠态自己的上边框与 55vh 上限在这里都不成立。 */
.iw-gw-bar > .iw-gw {
  flex: 1 1 auto;
  height: auto;
  min-height: 0;
  max-height: none;
  border-top: 0;
  background: transparent;
}
/* 兜底：外壳结构认不出来时只让插件面板让位（正常情况下整个应用都会让位，
   见 IdeGitWindowOverlay 里对 [data-shell-overlay] 父层的处理）。 */
html[data-iw-gitbar="panel"] .iw-root { padding-bottom: var(--iw-gitbar-height, 280px); }
/* 底栏里表头不是抓手（拖的是它上面那条 6px 的边），别给出可以拖的暗示。 */
.iw-gw-detached .iw-gw-head { cursor: default; }
`

/** Render the stylesheet as a React element so unmounting removes it. */
function IdeStyles() {
  return h('style', { key: 'dsh-ide-window:css' }, IDE_CSS)
}
