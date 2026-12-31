# dsh-ide-window 项目上下文（给新会话用）

> 这份文件是**接手这个项目时该知道的一切**：约定、架构、功能、踩过的坑。
> 在这个目录下新建 DSH 会话时会被自动注入；也可以在别的会话里手动 `@AGENTS.md`。

---

## 一、一句话说清项目

给 **DeepSeek Harness（DSH）** 写的一个客户端插件：把中央区域做成**代码工作区**——
左侧文件树 + 编辑标签页 + 实时源码，进入时默认收起 DSH 自己的左侧导航栏（可在设置里关掉），
对话仍然可达（`⌘1` 返回对话 / `⌘2` 打开代码工作区 / `⌥1` 开关底部 Git 窗口）。

- 仓库：`https://github.com/simons-jiang/dsh-ide-window`（分支 `main`）
- 包名：`dsh-ide-window`
- 目标 DSH 版本：`0.2.2-rc.3` 及以上（桌面应用 + Web profile 都要能跑）
- LSP 管道包版本**跟随当前 DSH**（引导脚本从 Info.plist / exe 版本读，不写死；已装过而只是 DSH 升级后没对齐时，弹窗可直接「一键更新管道包」）
- 语言栈：宿主 `index.js`（Node ESM）+ 客户端 `src/client/*.js`（无构建链，手写 `h()`）

---

## 二、硬约束（**违反就不算完成**）

| # | 约定 | 说明 |
|---|---|---|
| 1 | **绝不修改 DSH 本体** | `/Applications/DeepSeek Harness.app` 只读。所有对 DSH 源码/类型定义的访问都是 `read-only`（用 `ELECTRON_RUN_AS_NODE=1` 读 `app.asar`）。任何写操作只能落在 `~/.dsh/profiles`、`~/.dsh/sessions`、`~/.dsh/lsp-*`、插件自身目录 |
| 2 | **每次改完必须自证** | 跑 `npm test`；`./check-dsh-untouched.sh` 必须输出「DSH 本体未被改动 ✓」；涉及 UI 的改动要用浏览器实测（见第六节） |
| 3 | **没有明确指令不提交** | 只有用户说「提交」「推送」「提交并推送」才动 git。只改代码时交付「改动清单 + 建议 commit message + 验证结果」 |
| 4 | **提交信息规范** | `<type>: <中文描述>`（feat/fix/refactor/style/chore/docs）；**不要**加 `Co-Authored-By` |
| 5 | **编译/测试失败禁止推送** | 先报告失败原因 |
| 6 | **UI 必须与 DSH 一致** | 一律用 DSH 的设计 token（`--dsw-alias-*`、`--dsw-specific-menu`、`--dsw-elevation-prominent`、`--dsw-radius-*`），不自己造色值 |
| 7 | **诚实报告** | 做不到就说做不到，不假装实现（例如 DSH 没有「插入对话草稿」的插件 API，就不要假装能一键加进上下文） |
| 8 | **每个功能都要过系统兼容** | 插件同时支持 **macOS + Windows**。任何新功能（含修 bug）在交付前都必须走一遍下面的「新增功能兼容清单」：碰路径就归一化、碰外部命令/二进制就走平台层、碰文案就区分 ⌘/Ctrl，不能只在 macOS 上验证就完事 |

---

## 三、架构

### 3.1 两半：宿主 + 客户端

```
index.js               宿主（Node ESM）：注册 20 条 HTTP 路由，转发到 DSH 服务
client.js              客户端产物（build.mjs 生成，**必须提交**）
src/client/*.js        客户端源码片段（构建时按文件名排序拼接）
build.mjs              把 26 个片段 + locale 拼成 client.js
cordis.patch.yml       bundle patch：把插件插入 profile（id: dsh-ide-window）
locale/{zh,en}.json    UI 文案（中英各 889 个键，键集合必须一致）；插件管理器也从这里读标题/描述
docs/guides/*.en.md   安装引导的英文原文（中文是同名不带 .en 的那份）
```

**为什么有切片 + 构建**：浏览器模块加载器每个包只吃**一个**文件，所以源码必须合并成一个 factory body。片段前缀数字 = 拼接顺序。

| 片段 | 职责 |
|---|---|
| `00-css.js` | 全部 `.iw-*` 样式（单文件注入 `<style>`） |
| `05-icons.js` | 内联 SVG 图标（`ideSvg` 统一 16 网格） |
| `05-shortcut-registry.js` | **所有快捷键的唯一登记处** `IDE_SHORTCUTS` |
| `06-platform.js` | **客户端平台层**：`toPosix/toNative`、`isAbsolutePath`、手势选项与按键文案（`apply()` 里按 `ctx.shortcuts.platform` 换实例） |
| `07-log.js` | **客户端日志**：100 条环形缓冲 `ideLogRecord/ideLogSnapshot`，供「复制诊断信息」上报 |
| `10-core.js` | store（`useSyncExternalStore` 订阅）、偏好持久化、标签页/历史/视图状态、字体行高换算 `ideCodeLineHeightPx` |
| `15-drag.js` | **弹窗拖动**：全局监听 `.iw-pop-head` / `.iw-palette-handle` / `.iw-setup-title`，`transform` 移动 + 视口夹取 |
| `12-theme.js` | **配色主题**：注册表（29 套）、`<link id="iw-theme-link">` 切换、状态栏切换器；主题同时提供 9 个语法色变量（含形参色 `--iw-syn-param`）与 10 个括号层级色 `--iw-br-0..9`；对外发布主题（见 3.6） |
| `20-tree.js` | 文件树（展开、筛选、拖宽、Esc 清空筛选） |
| `30-code.js` | 代码视图（行渲染、符号点击、跳转、右键菜单挂载） |
| `40-panel.js` | 面板骨架（工具栏、消息 toast、布局、字号 CSS 变量） |
| `41-merge.js` | **三方合并模型**：base→本地/远程的行级 hunk、重叠 change 归冲突组、按「接受/忽略」决策拼结果；纯函数，`test/merge.mjs` 覆盖 |
| `42-git.js` | **Git 分支按钮**：工具栏分支徽标 + IDEA 式弹层（搜索 / 更新 / 提交 / 推送 / 新建 / 合并 / 中止合并，本地 / 远程分支，分支行 `›` 签出/合并/推送），提交/推送/更新/新建/合并五个对话框，以及冲突文件列表与「本地 | 结果 | 远程」三栏合并工具 |
| `43-git-window.js` | **底部 Git 窗口**：分支树、提交图、提交历史、提交详情与文件；只读走 `/dsh-ide/git` 的 `history` / `commit-detail`，动作复用 `42-git.js` 的对话框；默认打开，`⌥1`/`Alt+1` 开关 |
| `45-tracker.js` | 会话追踪（面板与当前会话/工作区绑定） |
| `57-lsp-servers.js` | **语言服务目录**：设置里的「语言服务」区（10 个可用服务器 + 安装/卸载引导）、「没有语言服务」的安装引导弹窗 |
| `59-gesture-settings.js` | 设置分区（快捷键 / 字号 / 语言服务）+ 标签页右键菜单组件 |
| `60-jump.js` | 文件地址声明与跳转拦截（`dsh-resource://file/session/**`） |
| `61-sidebar-workspace.js` | **右侧栏代码工作区**：页面标签 `dsh-ide-window-workspace` 的主体（`IdeSidebarWorkspace`），复用面板/代码页但默认收起目录树与 Git 窗口；文件地址跳转后的落点 |
| `65-lsp.js` | LSP 语义辅助（符号消歧、注解属性、外部字段位置映射） |
| `66-callchain.js` | 调用链（Alt+单击）：沿 `findReferences` 向上递归，思维导图式浮层 |
| `68-grep.js` | 工作区搜索 + jar 源码查询客户端 |
| `70-palette.js` | Search Everywhere（所有/类/符号/文件/文本/操作，默认所有） |
| `90-apply.js` | 全部注册（槽位、快捷键、命令、设置项）+ `enter()/openPanel()` |
| `font.css` | **字体专用样式**（代码区 / 文件树 / 设置预览）：由 `build.mjs` 内联成 `IDE_FONT_CSS` 拼进样式表，不参与片段拼接；改字体只改这里 |

### 3.1.1 语法着色（`ideTokenize`）

逐行词法分析，不依赖编译器；命中顺序固定：整行注释 → 字符串 → `//` 注释 → `@注解` → 单词 → 数字 → 标点。

**配色按 Material Theme UI 的语义**（用户选定；取值直接从它的 `src/main/resources/colors/*.xml` 核对过）：

| 角色 | 判据 | 颜色类 | 样式 |
|---|---|---|---|
| 关键字 | 命中**本语言**关键字表 | `.iw-kw` | **斜体** |
| 字符串 / 数字 | 字面量 | `.iw-str` / `.iw-num` | — |
| 注释 | 注释 | `.iw-com` | 斜体 |
| **注解** `@Override` | `@` + 名字 | `.iw-ann` | 颜色 = `--iw-syn-function`（Material 的注解就是方法色） |
| 类型（类名） | 首字母大写 | `.iw-type` | 主题自己的类型色 |
| **常量** `WEB` `UTF_8` | 全大写 + 下划线 | `.iw-type.iw-const` | 颜色 = `--iw-syn-number` |
| 方法（**声明与调用同色**） | 后面跟 `(` 或前缀 `::` | `.iw-fn` | Material 里两者一色 |
| **形参** | 签名里 `类型 名字`（可带注解前缀），并按方法体作用域补齐 | `.iw-param` | 颜色 = `--iw-syn-number` |
| **静态成员** | `Upper.member` 访问、含 `static` 的声明行 | `.iw-static` | **斜体** |
| 局部变量 / 实参 / 字段 | 其余 | 无色 | 正文色 |

- **颜色与可点击性解耦**：`.iw-fn`/`.iw-param`/`.iw-static` 这些类只负责语义与命中测试，颜色由 CSS 决定；`ideSymbolOfRun` 必须按**类名集合**判断（`cls.split(' ')`），不能再用 `cls === 'iw-fn'`。
- `ideMarkStatics(lines, runsByLine)` 补「声明行」的静态标记（`Upper.member` 在词法器里就能认）；它和 `ideMarkParamScopes` 一样：函数体里不能写花括号字面量（`harness` 的 `grabSource` 按括号配对截取）。
- **`--iw-syn-annotation` 必须等于 `--iw-syn-function`、`--iw-syn-param` 必须等于 `--iw-syn-number`**，`test/theme.mjs` 断言这两条。

括号按**嵌套层级**分色（`.iw-br` / `.iw-pa` + `level-0..9`，**10 档**一轮回）：

- 层级由 `ideTokenizeTracked(text, lang, depth)` **跨行累计**，`30-code.js` 对整份文件折一次（`runsByLine`），行组件不再自己分词；
- 闭合括号用它那一层的颜色（`nesting - 1`），和开括号对上；圆括号整体 `opacity: .78`，别抢花括号的视线；
- **每套主题显式定义 10 个括号色 `--iw-br-0..9`**（色相 36° 一档铺满一圈；深色主题 L68/S72，浅色 L40/S62）。不要再「借语法色」：语法色只有 8–9 个且互相撞色（`annotation` 与 `type`/`function` 同色），4 档就到顶了——层级一多就分不开（用户实测反馈）；
- 超过 10 层回到第 0 档（`depth % 10`）。`test/harness.mjs` 与 `test/theme.mjs` 都断言「同一主题里 10 色互不相同」；
- 颜色**直接用主题变量，不做 `color-mix`**——混标点色会把颜色冲淡，深色主题里更难分辨；
- `00-css.js` 整体是一个模板字符串，**注释里不能出现反引号**（会把字面量断开，构建产物直接语法错误）。

**主题从哪来（29 套）**：23 套取自 Material Theme UI 官方仓库（`themes/regular/*.theme.json` 给界面色、`colors/*.xml` 给语法色），6 套移植主题取自各自上游 VS Code 仓库。生成脚本：

- `tools/theme-shared.mjs`：颜色计算 + 一份 palette → 主题 CSS（token 名称/顺序必须和手写主题完全一致）
- `tools/gen-material-themes.mjs <源目录>`：Material 的 json+xml → 主题
- `tools/gen-vscode-themes.mjs <源目录>`：VS Code 主题 json（JSONC，可能需要去注释）→ 主题

源文件**不入库**（上百 KB×20+），生成脚本头部写着仓库路径；新增主题 = 往 `SCHEMES/THEMES` 表里加一行 + 重新生成 + 在 `themes/index.json`、`IDE_THEMES`、`locale/{zh,en}.json`（`theme_<id 下划线>`）各加一条 + 改 `test/theme.mjs` 的三个计数。

**主题切换器（`IdeThemeSwitcher`）每个主题前面有一个 15px 圆点，颜色就是该主题的 `accent`**（`IDE_THEMES` 里的字段，取主题文件的主色；主色本身太暗的主题如 Horizon / Noctis / Shades of Purple 用它的 function 色）。圆点用 inline `background` 上色，**不要**再回到「每个主题一条 `.iw-theme-dot--xxx` 背景规则」，那样只有底色、看起来非黑即白（用户实测反馈）；行高 30px、字号 13px、选中行给圆点加一圈品牌色描边。`test/theme.mjs` 会断言每个主题都登记了合法的 `#rrggbb`。**仍未收录**：Prism Dark、Omni、Islands Dark——Material 只做了移植，仓库里没有它们的配色源。

**主题变量（9 个语法色）**：`--iw-syn-keyword / string / number / comment / annotation / type / function / punct / param`，外加 10 个括号色 `--iw-br-0..9`。旧版本的 `--iw-syn-field` 已随路线 1 回滚删除。

形参仍然可点击（`ideSymbolOfRun` 认 `iw-param`），⌘+单击/双击照常跳转。

- **`grabSource` 截取的函数里不能出现花括号字面量**：`test/harness.mjs` 按括号配对取函数体，`{` 或 `}`（哪怕在注释、字符串里）都会让它数错并抛 `unbalanced`。比较括号请用 `run.text.charCodeAt(0) === 125` 这类写法。
- **关键字表按语言分开**（`ideKeywordsOf(lang)`）：java / kotlin / scala / groovy / ts+js / go / py / rs / c+cpp+cs / sh / sql / swift / 数据类（json+yaml+toml+conf）/ 无关键字（xml、css、未知后缀）。**不要再合并回一张多语言大表**——早先就是一张表，Java 里名叫 `type`、`object`、`range` 的普通参数被染成关键字色，同一行参数有的有色有的没有（用户实测反馈）。
- 新增语言 = 加一张 `IDE_KEYWORDS_*` 表 + 在 `ideKeywordsOf` 里 `case`；`test/harness.mjs` 里有分词用例（`type` 在 Java 无色、在 TS 是关键字、`A::b` 上方法色…）。

### 3.2 平台层（`platform/`，只支持 macOS + Windows）

**所有与操作系统相关的行为都在这里**，上层只调 `platform.*`，不再出现 `process.platform` 分支：

| 文件 | 职责 |
|---|---|
| `platform/contract.js` | 接口文档 + `PLATFORM_METHODS`（测试用它断言实现完整） |
| `platform/macos.js` | `toPosix` 恒等、`.../rg` |
| `platform/windows.js` | `\` ↔ `/` 互转、`rg.exe`、`.bat/.cmd` 需要 shell |
| `platform/index.js` | `createPlatform(os)`：**只有 macOS（`darwin`/`macos`/`mac`）用 macOS 实现，其他一律 Windows** |

接口：`name`、`toPosix()`、`toNative()`、`isAbsolutePath()`、`expandUserPath()`、`ripgrepSuffixes`、`needsShell()`、`packageManagerCommand`、`pnpmCommand`。

根路径不是平台差异：需要时用 `node:path` 的 `parse(path).root`。

**路径约定**：插件内部（路由、偏好、浏览器、LSP 结果、jar 路径）**一律 POSIX 斜杠**；平台只在边界转换（`toPosix` 进、`toNative` 出），所以文件树、FQN、工作区判定这些逻辑不用关心系统。宿主：`scopeOf()` 用 `platform.isAbsolutePath()` 判根路径、`safeRelativePath()` 统一相对路径；客户端：`ideAbs/ideRelativeTo/ideSplitPath/ideAncestorDirs/ideParent/ideBasename/ideFqnOf` 先过 `idePlatform.toPosix()`，`enterProject/setRoot` 在入口归一化根路径。

新增一个系统 = 实现 `contract.js` 的接口 + 在 `platform/index.js` 注册；新增一处系统差异 = 接口加一个成员 + 两个实现各写一遍。

**新增功能兼容清单（每次加功能/修 bug 都要过一遍）**

1. **碰路径 → 归一化**：任何来自 DSH、Git、LSP、用户输入的路径，先 `toPosix`（宿主 `platform.toPosix` / 客户端 `idePlatform.toPosix`）再比较或拼接；展示/复制给用户时用 `toNative`。不要在代码里写死 `/` 或 `\\` 拼接（源文件里就是反斜杠本身）。
2. **碰外部命令/二进制/系统目录 → 走平台层**：`spawn` 的命令名、`-sources.jar` 的扫描根、ripgrep 二进制、默认浏览器命令，都必须从 `platform.*` 取；发现缺口就在 `contract.js` 加成员，然后 `macos.js` 与 `windows.js` 各实现一份（`test/platform.mjs` 会自动断言实现完整）。**Windows 上 `.bat`/`.cmd` 必须带 `shell: true`**（Node CVE-2024-27980 之后直接抛 EINVAL，被 `stderr: 'spawn-failed'` 吞掉就成了「点了没反应」）——统一用 `platform.needsShell(path)` 判断。
3. **碰快捷键/手势/菜单文案 → 区分平台**：`⌘`/`⌥` 只属于 macOS，Windows 用 `Ctrl`/`Alt`；客户端统一走 `idePlatformOf(...).gestureLabelKey / gestureChoices / bindingGlyphs`，不要再写 `platform === 'macos' ? ... : ...`。
4. **碰「在系统里打开」类能力 → 先确认两端都有**：Windows 没有 Finder/终端那种统一入口，拿不准就别做成功能（本次「在 Finder 中显示 / 在终端中打开」就是因此删除的）。
5. **测试**：`npm test` 必须绿（含 `test/platform.mjs`）；涉及路径解析的功能，在 `test/harness.mjs` 里补一条注入 Windows 平台的用例（`withPlatform`）。客户端与宿主各自实现了一份路径规则（浏览器不能 import 宿主代码），`harness` 里的采样对比（`toPosix`/`isAbsolutePath` 六个样例）就是防漂移的锁，改规则必须两边一起改。
6. **实测**：macOS 上按第六节跑一遍；Windows 上至少按 `AGENTS.md` 第九节的清单人工过一遍（或等实机验证），**未验证要在交付时明确说明**。

> 规则简化：**只有 macOS 走 macOS 分支，其他系统一律按 Windows 处理**。所以新增分支时只问一句「这是 macOS 特有的吗？」，不是就写进 Windows 实现。

### 3.3 宿主路由（`index.js`）

| 路由 | 作用 | 关键实现 |
|---|---|---|
| `/dsh-ide/lsp` | 转发 `ctx.lsp`（definition/references/implementation/hover） | 0 基 UTF-16 位置；位置路径先 `relativize()` 成工作区相对 POSIX（比较前两边都过 `platform.toPosix`，Windows 大小写不敏感——否则 `C:\ws` 和 `C:\ws/a.java` 永远对不上，位置会以绝对路径回给浏览器，弹层读不到文件就没有代码片段） |
| `/dsh-ide/grep` | 工作区文本搜索 | 走 DSH workspaceFiles |
| `/dsh-ide/diff` | 单文件 VCS 改动块 | `git diff -U0`，解析成行区间 |
| `/dsh-ide/jar` | 依赖源码 | 扫 `~/.m2/repository/**/*-sources.jar`（1900+ 个，按 mtime 新→旧，单次预算取插件设置「jar 源码扫描上限」，默认 3000、上限 20000；实测扫完全部 1932 个约 150ms），**进程内解析 ZIP 中央目录**，不反编译、不复制、不落盘 |
| `/dsh-ide/status` | 工作区未提交文件 | `git status --porcelain=v1`，返回 `{path, status}` |
| `/dsh-ide/blame` | 每行的最后提交人 | `git blame --line-porcelain`，返回 `{line, author, time}` |
| `/dsh-ide/doctor` | 依赖自检 | `ctx.get('lsp')` 是否挂载，返回 `{lsp}`；引导页据此弹出 |
| `/dsh-ide/kinds` | Java 声明类型（树图标） | 读文件头 8 KB 解析 `class/interface/enum/record/@interface`，一次最多 300 个路径 |
| `/dsh-ide/log` | 文件的提交历史 | `git log --date=short --pretty=format:%h%x09%an%x09%ad%x09%s -n ≤100 -- <path>` |
| `/dsh-ide/refs` | 分支与标签 | `git for-each-ref refs/heads refs/tags`，返回 `{name, kind}` |
| `/dsh-ide/patch` | 差异文本 | `git diff -U<context> <base> [target] -- <path>`（默认 3，差异窗口传 1000000 取整文件）；根提交回退 `git show --unified=<context> --patch`；未跟踪文件返回 `untracked` |
| `/dsh-ide/text` | 复制文件内容 | 读整个文件（≤512 KB），返回 `{text, truncated}` |
| `/dsh-ide/diagnostics` | 诊断日志 | `{action:'read'}` 返回本机最近 100 条事件 + 日志文件路径；`{action:'report', entries}` 接收浏览器缓冲的事件并写入同一文件（`level:'client'`） |
| `/dsh-ide/theme` | 主题样式表 | `GET ?id=<主题>` 返回 `themes/<id>.css`（唯一非 JSON 路由，浏览器用 `<link>` 取）；id 只允许 `[a-z0-9-]`，未知 404、非法 400 |
| `/dsh-ide/plugin-update` | 插件自身的版本与自更新 | `{action:'status'}` 读**本插件 package.json** 的版本（`pluginOwnVersion()`，就是正在跑的代码）+ registry `latest`，返回 `{current, latest, updateAvailable}`；`{action:'update'}` 先比版本——**一致（或本地更新）直接回 `{upToDate:true}`**，不一致才交给 profile 的 `pluginManager.updateBundle('dsh-ide-window', latest)`（和「插件」页同一个入口：pnpm 安装、写 profile、热应用）；管理器没有该 bundle（`link:` 开发安装）回 409 `plugin-update-not-managed`，管理器拒绝（比如 `file:` 安装）回 502 `plugin-update-refused`。**不要用 npm 直接装**：插件装在 profile 的 pnpm 工作区里，npm 写出来的目录 DSH 加载器不认。该路由是应用级操作，**不走 `scopeRefusal`**（没有会话也能查/更新） |
| `/dsh-ide/lsp-update` | 语言服务器版本与一键更新 | `{action:'status'}` 从 `~/.local/lib/dsh-lsp/node_modules/dsh-lsp-java`（其次 npm 全局）读已装版本 + registry `latest`，返回 `{installed, latest, path, updateAvailable}`；`{action:'update'}` 用**具体版本**跑 `npm install dsh-lsp-java@x.y.z --prefix <安装根>`（Windows 走 `platform.packageManagerCommand` = `npm.cmd` + shell），装完回读版本，仍落后就报 `lsp-update-stale`（npm 退出 0 但目录没换的情况）；并发点击复用同一个 Promise；**失败时错误对象带 `command`**（`shellCommandLine()` 拼好、含空格的参数加引号），界面在错误下面显示命令块 + 「复制命令」，用户能直接手动重跑 |
| `/dsh-ide/lsp-install` | 语言服务一键安装 | 应用级路由（不走 `scopeRefusal`），接收 `{language}`，只接受宿主白名单 `LSP_SETUP_CATALOG`（Java/PHP/Kotlin/TypeScript/Python/Shell/JSON-HTML-CSS/Go/SQL/C/C++）。先按 `/dsh-ide/lsp-pipeline-update` 同一段逻辑补齐/更新必需管道包，再装语言服务器（npm 类装到 `~/.local/lib/dsh-lsp`，Go 类 `go install`，C/C++ 只探测已有 clangd），最后用 `configEditor.insert/edit` 写 `lsp` / `lsp-stdio` 行和 `servers.<lang>`；成功回 `{pipeline, servers, restartRequired}`，失败按 `lsp-install-*` / `lsp-config-*` / 管道包错误码带回 `command`，客户端保留安装引导 |
| `/dsh-ide/lsp-pipeline-update` | DSH 侧 LSP 管道包对齐版本 | `{action:'status'}` 返回 `lspPipelineReport`（优先读启动器的 `profileContext.runtimeVersion` / `.dir`）+ `targets`；`{action:'update'}` 用启动器 `profileContext.packageManager`（缺省回退 `dsh-runtimes` 自带 Node + pnpm.cjs，再退回 PATH 的 pnpm）在 profile 目录跑 `pnpm add --save-exact <包>@<DSH 版本>`：只更新已装包，并补齐缺失的必需 `dsh-lsp` / `dsh-lsp-stdio`（未装的可选 `dsh-tool-lsp` 不装）。装完回读版本，仍不一致报 `lsp-pipeline-update-stale`，失败带回 `command` 供界面复制；应用级路由，不走 `scopeRefusal` |
| `/dsh-ide/lsp-budget` | Java 语言服务的 sourceJarBudget 设置（由依赖与源码的 jarBudget 同步） | `{action:'get'}` 返回 `{editable,budget,defaultValue,min,max,reason}`；`{action:'set',budget}` 通过 `configEditor.edit()` 改 `dsh-lsp-stdio` 的 `servers.java.initializationOptions.sourceJarBudget`（默认 3000，范围 100–20000），保存后语言服务重启；这是应用级设置，不走 `scopeRefusal` |
| `/dsh-ide/symbols` | 一个源码文件的大纲（类/方法/字段/初始化块等的行范围） | `{workspaceRoot, file}` → `{ok, symbols}`。按扩展名选服务器（`SYMBOL_PACKAGES`：`.java` → `dsh-lsp-java` ≥0.0.3、`.php` → `dsh-lsp-php` ≥0.0.2、`.kt` / `.kts` → `dsh-lsp-kotlin`），用它的 `src/symbols.mjs` 的 `flatSymbolsOfSource` 解析（tree-sitter，纯函数，不另起进程）；目录查找先看 `~/.local/lib/dsh-lsp`、`~/.npm-global`，再问一次 `npm root -g`（PHP 的引导是 `npm install -g`）。按「路径 + mtime + 大小」缓存 60 条；服务器没装/太旧回 `{ok:false, reason:'unavailable'}`，客户端退回正则。调用链的「这条引用属于哪个方法」走这里——`findReferences` 只给位置，不给归属 |
| `/dsh-ide/git` | 分支徽标、Git 写操作、分支直接更新与冲突解决 | `{action}` → `info` 返回 `{repo, branch, detached, upstream, ahead, behind, files, conflicts, conflictCount, branches, incoming, outgoing, merging, rebasing, lastCommit}`；`fetch`（更新对话框打开时先拉准）、`pull`（`strategy: merge/rebase`）、`push`（无上游时 `setUpstream: true` 走 `push -u`，优先 origin；可选 `branch` 推送指定本地分支，不需要先切过去）、`commit`（`message` / `paths` / `amend`，先 `add -A -- paths` 再 `commit -- paths`，只提交选中文件）、`rollback`（`paths`，把选中文件的工作区与暂存区恢复到 HEAD；未跟踪文件/目录用 `git clean -fd` 删除，重命名同时还原旧路径）、`create-branch`（`checkout` 可选）、`switch`（远端分支自动建跟踪分支）、`merge`、`abort-merge`（合并与变基都支持）。冲突解决：`conflicts` 列未合并文件、`conflict` 读 stage 1/2/3 + 冲突分块、`resolve` 写回并 add、`resolve-side` 整文件选边、`complete-merge`（merge 时 `git commit --no-edit`，rebase 时 `git rebase --continue`）、`update-branch`（非当前分支：fetch 上游后快进，分叉时生成无工作区合并提交；当前分支、冲突或已在其他工作树签出时拒绝）；只读动作 `history`（提交历史）与 `commit-detail`（提交说明与改动文件）供底部 Git 窗口。参数全走 argv，不拼 shell；分支名过 `check-ref-format --branch`，路径过 `safeRelativePath`；网络命令 240 秒超时并带 `GIT_TERMINAL_PROMPT=0`、`GIT_MERGE_AUTOEDIT=no`、`GIT_EDITOR=true`。只读会话只放行 `info` / `conflicts` / `conflict` / `history` / `commit-detail`（`routeChangesWorkspace`） |
| `/dsh-ide/lsp-detect` | 语言服务器装没装 | `{bins:[{id,bin}]}`（≤32 条，`bin` 只接受裸命令名）→ `{results:[{id,bin,found,path}]}`。**只走文件系统**：PATH + `~/go/bin`、`~/.local/bin`、`~/.npm-global/bin`、`/opt/homebrew/bin`、`/usr/local/bin`；POSIX 要求执行位，Windows 按 `PATHEXT` 补扩展名。**绝不 exec**——启动服务器会建索引，检测不能顺手拉起来；`findExecutable()` 是纯函数，`test/detect.mjs` 同时锁 macOS 与 Windows 两套规则 |

### 3.3.1 跨插件主题约定（和 dsh-git-window）

代码工作区选的配色要能带着同页的 `dsh-git-window` 一起变，靠三条约定，**只有本插件写、对方只读**：

| 通道 | 形状 | 用途 |
|---|---|---|
| `localStorage['dsh-theme']` | 主题 id 字符串，空/缺失 = 跟随 DSH | 后加载的插件启动时能立刻读到 |
| `window` 事件 `dsh-theme` | `{ detail: { id } }` | 同页立即生效，不用刷新 |
| `data-dsh-theme` 属性 + `/dsh-ide/theme?id=<id>` | 主题文件选择器就是 `[data-dsh-theme="<id>"]` | 对方给自己的根节点加属性、`link` 同一份样式表即可套用 |

主题除了 alias token，还统一提供 `--iw-syn-param`（形参色）与 `--dsw-alias-markdown-inline-code`（= `--dsw-alias-bg-layer-3`）给行内代码，`test/theme.mjs` 会断言 10 套主题的 token 集合一致。

改主题文件的选择器或键名 = 改接口，必须同步改 `dsh-git-window`（它的 `src/client/05-theme.js` 只读这三样）。对方没装本插件时样式请求 404，它保持自己的 token 外观，不会报错。

**字体设置也走同样的「发布、别人只读」契约**（`idePublishFont`，10-core）：

| 通道 | 形状 | 用途 |
|---|---|---|
| `localStorage['dsh-ide:font']` | JSON `{ family, size, lineHeight, treeSize }` | 后加载的插件启动时读取 |
| `window` 事件 `dsh-ide:font` | `detail` 同上 | 同页立即同步 |
| `:root` 上的 CSS 变量 | `--iw-font-mono` / `--iw-font-size` / `--iw-font-line-height` / `--iw-tree-font-size` | 只靠样式跟随的插件直接用 |

- 每次 `setCodeFontSize` / `setCodeFontFamily` / `setCodeLineHeight` / `setTreeFontSize` 都会发布一次，插件 `apply()` 时再发布一次初始值（后加载的插件才有东西可读）；`family` 是原始字体名（空 = 系统等宽），`lineHeight` 是倍数，`--iw-font-line-height` 是换算后的像素值。
- 和主题一样**只有本插件写这三个通道**；`dsh-git-window` 只读。加字段时三处一起加，别只改 event。

### 3.3.2 国际化：语言跟随 DSH 的「设置 → 通用 → 语言」

**唯一事实来源是 `locale/{zh,en}.json`**（构建时内联成 `IDE_TEXT_ZH` / `IDE_TEXT_EN`，`meta` 只留给插件管理器）。**不要**在组件里写死中文或英文文案；中文注释不算。

- **语言从哪来**：`ctx.locale`（DSH 的 locale 服务）的 `getSnapshot().active`，不是浏览器语言、也不是系统语言；`document.documentElement.lang` 只在没有 locale 服务时兜底。插件注册 `zh`/`en` 两个字典（外加 `zh-CN`/`zh-Hans` 别名），DSH 支持的其他语言（ja/es/fr/…）沿 DSH 自己的回退链落到英文。
- **组件取 `t`，不取 `translate`**：槽位注册声明了 `locale: IDE_NS`，DSH 会把 `t` 作为 prop 注入，并且**每次语言切换都重新发一个 `t`**。所以组件统一用 `const tr = ideTranslateOf(props)`（`t` 优先，`translate` 兜底）。这条决定了 `useMemo(..., [tr])` 能不能在切换语言后重算——Code Vision 的「N 个用法」、用法树的「未分类/默认包/（导入）」、悬浮卡的「第 N / M 次」都靠它就地换语言，**缓存里存数字，不存句子**。
- **纯函数要显式传 `tr`**：`ideVisionLabel(usages, impls, tr)`、`ideGroupUsageRows(rows, tr)`、`ideFloatNotice(event, tr)`、`ideFloatTranscript(entries, limit, tr)`、`ideLspGuide(entry, action, tr)`、`ideFloatDetail(text, max, tr)`；测试里不传时退回键名/空串，不要依赖模块级状态。
- **store 也要翻译函数**：`store.setTranslator(translate)`（`apply()` 里注入），状态栏那种数据层生成的句子（「文件过大，仅加载前 N 行」）才不会写死中文。
- **引导按语言取**：`ideGuideText(id)` 读 `ideActiveLang()`（镜像 `ctx.locale`），`docs/guides/<名>.md` 是中文、`<名>.en.md` 是英文，`build.mjs` 内联成 `{zh, en}`。**加一份引导 = 两个语言文件一起加**；`test/i18n.mjs` 会校验占位符集合一致、英文里没有中文。
- **宿主不返回中文**：`index.js` 的 `RouteError` 用语言无关的英文 `message` 做诊断，结构化信息放 `details`（如 `{to, latest}`），客户端按 `code` 翻成当前语言（`ideLspUpdateErrorText`）。路由里的中文只允许出现在注释与日志里。
- **语言服务目录**：命令、扩展名、id 是技术标识保持字面量；说明/按系统写的安装步骤用 `noteKey` / `installKey` / `removeKey` 指向字典（`ideLspGuideField` 解析），`serverIds` 的连接符也是字典键（`lspServerIdJoin`）。
- **标点跟着语言走**：中文用「（）：、」，英文用半角。拼句子时用带占位符的键（`settingsLspVersionNote`、`settingsLspCopyWithAction`、`settingsMavenRepoInUseLine`、`floatRunningElapsed`），**不要**在代码里写 `（${x}）` 这种全角模板。
- **框架 `t` 复述键名时回落到 bundle 字典**：DSH 的命名空间字典是插件 `apply()` 时注册的。插件热更新（设置页点了「更新版本」但没重启/刷新）后，页面里还是**旧版字典**，新加的键会被 `t` 原样吐回来，界面就露 `settingsDepsGroup` 这种原始键名（用户实测）。`ideTranslateOf` 现在先问框架 `t`，返回空或等于键名时改用 `ideOwnText`（bundle 自己的中/英字典，两份都查、参数照填），并按框架 `t` 记忆化——`useMemo(..., [tr])` 的身份判断不会被破坏。刷新页面能直接修好旧页面，这层兜底是防「更新完没刷新」再露键名。
- **调用点也要传够占位符**：模板里写了 `{running}` / `{failed}` 这类参数，调用处少传一个，界面就原样显示 `{running}`（踩过：悬浮卡的运行行只传了 `elapsed`，于是「{running}，用时 1 秒 ···」）。`test/i18n.mjs` 现在会扫 `tr('key', { … })`，把模板里出现、对象里没有的占位符报出来（`{ source }` 简写算传了，带 `...` 的调用跳过）。
- **验证**：`node test/i18n.mjs`（键集合、占位符、英文无中文、代码里用到的字面量键都在、引导按语言取）；界面本身在浏览器里切换 DSH 语言实测，切换后不需要刷新。

### 3.4 用到的 DSH 槽位

| 槽 | 用途 |
|---|---|
| `main`（keyed `dsh-ide-window:code`） | 面板占中栏 |
| `conversation.header.leading` | 会话表头左侧的入口按钮 |
| `settings.section`（id `dsh-ide-window`，order 70） | 设置左侧导航里的独立一页「代码工作区」（与「归档管理」同级） |
| `shell.overlay`（list） | 面板内浮层（用法弹层等）+ 悬浮助手卡（`dsh-ide-window:float`，order 60） |
| `sidebar.right.pane.tab` | 文件地址认领（body 只转发，不渲染）+ 右侧栏代码工作区主体（`dsh-ide-window:workspace`） |
| `sidebar.footer.action` | 左下角入口 |

> `shell.bottom` 是**单例槽**，已被 git 插件占用，**不要抢**。

### 3.5 诊断日志（出问题先看这里）

**宿主**（`index.js`）：`logEvent(level, scope, message, detail)` 写入两个地方——

1. **内存环形缓冲**（最近 200 条），`POST /dsh-ide/diagnostics {action:'read'}` 返回最近 100 条 + `logFile`；
2. **JSONL 文件** `$DSH_HOME/logs/dsh-ide-window.log`（默认 `~/.dsh/logs/…`，测试实例落在自己的家目录），超过 512 KB 轮转为 `.1`。

默认会记的：插件启动（平台 + Node 版本）、**每条路由失败**（`level` 按状态码取 warn/error，带路由、状态码、错误码与消息）、`spawn` 起不来、授权命令起不来。写文件失败不会抛（诊断不能反过来弄坏请求）。

**客户端**（`src/client/07-log.js`）：`ideLogRecord` 维护 100 条环形缓冲，记——

- 用户看得到的每条通知（`scope:'ui'`，这就是「点了没反应」的第一手线索）；
- 路由调用失败（`scope:'route'`：网络、非 JSON、`error.code`）；
- LSP 查询失败（`scope:'lsp'`：错误码 + 服务器原话）；
- 页面级异常（`scope:'window'`：`error` / `unhandledrejection`）。

`localStorage['dsh-ide:trace'] = '1'` 会把这些同时打到控制台；`__dshIdeWindow.diagnostics()` 直接取快照。

**上报**：Search Everywhere 里的「复制诊断信息」动作 → 把客户端缓冲 POST 给宿主（追加进同一个文件）→ 读回宿主最近事件 → 复制 JSON 到剪贴板。剪贴板不可用/无响应时**不阻塞**，通知里给出日志文件路径。

**排查姿势**：

```bash
tail -f ~/.dsh/logs/dsh-ide-window.log            # 桌面端
tail -f /tmp/dsh-ide-test/logs/dsh-ide-window.log # 自测实例
```

---

## 四、功能清单（都已实现并自测）

### 4.1 工作区与代码视图
- **返回对话按钮**：工具栏最左的对话泡泡图标（`iw-back-chat`，`title` 走 `ideShortcutTip`）。按钮 28×28、16px 图标、1px regular 描边，与窗口条相邻的侧栏开关 / 新建会话同为 DSH `.iconButton` 规格；网页版它就是工具栏第一颗按钮。macOS / Windows 桌面端窗口条占掉一部分顶部留白（`--dsh-frame-top-clearance`），靠 `data-platform='darwin'` / `data-windows-titlebar` 选择器把它绝对定位到窗口条里：macOS `top: 11px; left: var(--dsh-frame-leading-clearance, 8px)`（变量连控件后的 8px 空气一起算，直接接上就是同一节奏），Windows 按剩余留白垂直居中、`left: 8px`。
- **使用反馈**：工具栏最右侧、所有主体操作按钮之后的「使用反馈」按钮打开 `IdeFeedbackDialog`（复用 `iw-setup-backdrop` / `iw-setup` 的模态框样式）。放在右边是为了不挤占项目名、分支、历史、搜索等主体功能。两个选项分别打开仓库的 GitHub Issue Forms（`.github/ISSUE_TEMPLATE/bug_report.yml` / `feedback.yml`），底部还有「查看已有反馈」和关闭；链接是 `IDE_FEEDBACK_*` 常量，界面文字全部走 `feedback*` locale 键。按 Esc、点遮罩或点关闭都会关掉弹层。
- **变更日志**：工具栏「使用反馈」左侧的「变更日志」按钮打开 `IdeChangelogDialog`（同样复用 `iw-setup-backdrop` / `iw-setup`，卡片内滚动）。正文由 `build.mjs` 从 `CHANGELOG.md` 内联为 `IDE_CHANGELOG`（去掉开头 `# 更新日志` 标题），再用 `IdeFloatMarkdown` 渲染；底部有「在 GitHub 查看完整日志」与「关闭」。发版时如果包含来自 Issue / 反馈的修复，要在该版本下用 `### 致谢` 写明反馈者（附 Issue 链接）并感谢修复 PR 的作者。按 Esc、点遮罩或点关闭都会关掉弹层。
- 文件树：按需展开/筛选/拖宽/实时刷新/VCS 条；编辑器习惯的排序（文件夹在前，组内不区分大小写、自然排序 `file2` < `file10`）
- 文件树 VCS 着色：**有改动**的文件名蓝绿色（`#2fa79a`）、**新增/未跟踪**棕红色（`#b35f3d`）；数据来自 `/dsh-ide/status`（`state.vcs`，`path → 两位 porcelain 码`），在根目录确定、工作区变更帧（250ms 合并）、窗口聚焦、手动刷新时更新
- 文件图标：文件夹 20px；`.java` 按声明类型显示 `C`/`I`/`E`/`@`/`R` 徽标（`/dsh-ide/kinds`）；其他文件是文档轮廓 + 语言色首字母
- 文件树工具栏：定位当前文件 / 展开全部（逐层，≤200 目录）/ 收起全部
- 右键菜单定位：统一走 `useMenuPlacement()`——菜单挂在指针处，下方放得下就向下展开，放不下就让**菜单底边贴着指针**向上展开（高度是挂载后实测的，分隔线与分组都算）；超过面板高度才内部滚动。所以既不会被面板边缘裁掉，也不会离鼠标很远
- 标签页：多标签、中间键关闭、**右键菜单**（关闭 / 其他 / 全部 / 未修改 / 左侧 / 右侧 / 只读 / 添加到上下文 / 复制路径）
- **文件树右键菜单**：在代码工作区打开 / 复制文件内容、**复制引用回对话**、绝对路径、仓库相对路径、限定类名；**Git 分组**：使用 Git 追溯注解、显示差异（IDEA 式并排差异窗口，左右旧/新、行号与语法色）、显示历史记录、与修订比较…（最近提交列表）、与分支或标签比较…（分支/标签列表）；差异弹层与选择器用 `iw-overlay`，Esc 关闭
- 窗口聚焦：重读当前标签（`reloadActive`，内容 + git 色带）
- **导航历史记「行」，不记像素**：条目是 `{path, line, top}`，但**回退/前进只按 `line` 恢复**（`openAt(path, line, {record:false})`）——像素偏移会随字号、行高、内容长度漂移，按偏移恢复时「上一步」落在哪一行完全不可预期（用户实测：上一步/下一步看不到刚才那个方法）。`line` 取法的优先级：**用户点过的那一行**（`state.cursor`，由代码区的点击与手势 `store.setCursor(path, line)` 写入，只认当前文件）> 本次跳转的落点（`reveal > 0`）> 视口顶端那一行（`state.scroll[path]` 经 `ideLineAtOffset()` 换算，字号 × 行高倍数，与 `--iw-code-line-height` 同源）。
  - **光标行必须排第一**：用户在第 50 行双击 `supplierService.page(query)` 跳走时，`reveal` 可能还是上一次跳转留下的第 25 行（import），只认 `reveal` 会让「上一步」选中 import 行（用户实测）。
  - **恢复的行要高亮**：`openAt` 只是把 `reveal` 设成目标行，代码视图把这一行滚到视口里并加 `.iw-line.hit`；`revealApplied` 由视图自己标记，别在 store 里提前清掉
  - **不要再引入 `scrollStamp`**：它是「按偏移恢复」时代的补丁，现在每一步都换 `reveal`，定位效果天然会重跑
  - 与栈顶相同的 `{path,line,top}` 不重复入栈（`recordHistory`），避免「定义就在当前行」这类空跳在历史里留下原地一步
  - **换工作区要清空导航状态**：`enterProject` / `setRoot` 在根真正变化时一并 `clearedNavigation()`（`historyBack`/`historyForward`/`cursor`/`scroll`/`lastSymbol`）。这些值都按**相对路径**记，换个项目后同一个 `src/main/java/...` 是另一个文件，留着就会「上一步」跳到新项目的同名文件（用户要求）。只换 Session、根没变时不要清
  - **jar 源码标签也是历史里的一步**：切到**已打开的** jar 标签（`openJarSource` 的 else 分支）也要 `recordHistory()`——以前只在新开标签时记，于是从 Controller 双击进依赖 jar 里的常量后「后退」回不去（用户实测）；`revealJarTab`（同一个 jar 标签里从访问器落到字段）同理。**关掉的 jar 标签**在回退时跳过（`historyEntryRestorable`），不要为 `#jar#…` 合成路径新开假标签去读一个不存在的文件
- 项目跟随会话：面板根目录**永远由当前会话决定**（`45-tracker` 解析会话 → 工作区）；项目下拉只做「切到该工作区的会话」，不再持久化手动选择（原 `preferredRoot` 已删除）；切换项目走 `enterProject(root, session)`，**会话与根目录一次 patch、一次 restart**（分两步会让旧标签以新会话作用域重读，闪出 `outside-workspace` 红字）；面板里读 `getState()` 判断而非订阅 `rootPath`，避免手动切换被跟随逻辑回滚
- 对话里的文件卡片点开都走本插件工作区，不再打开右侧预览（捕获阶段拦 `click`）：**在右侧栏打开「代码工作区」标签**（`sidebarRight.openTab(IDE_SIDEBAR_WORKSPACE_KIND, { params: { path, line, revealChange } })`，见 4.1.7），中栏对话不被打断；只有侧栏服务缺失/调用失败时才回退 `selectPanel` 中栏面板：
  - **「已编辑 N 个文件」卡片**：点**文件行**在侧栏打开（行内隐藏 span 带绝对路径），并落到该文件第一处改动；如果工作区已经干净（这轮改动已提交），`/dsh-ide/diff` 的 `historyFallback` 会回退到最近一次触碰该文件的提交，不会停在文件开头。Markdown 文件带跳转行时自动切到「源码」视图，渲染预览没有行锚点，停在预览里等于没跳。**卡片头部仍打开官方 review**——一个列表最有用的事就是看整体差异
  - **「已编辑 <文件名>」卡片**（只有 1 个文件）：整张卡点进侧栏代码工作区
  - **交付文件卡**（`[data-presented-file]`）：点卡片进侧栏；卡片自己的操作按钮**不拦**
  - **悬浮助手卡的文件链接**同样走 `openInWorkspace` 进侧栏；打开外部文件（不在工作区里）仍回退 `openExternal` + `openPanel`
  - **文件地址**（`dsh-resource://file/session/**`，包括 DSH 代码工作视图、轨迹、官方改动审查里的文件链接）：`60-jump.js` 认领，`jumpFromAddress` 改走 `openSidebarWorkspace` 并关闭认领标签，不再选中栏
- 视图持久化：每个工作区记标签/激活项/展开目录/树宽/树可见性（≤3 个）
- 大文件保护：>6000 行或超字节上限时截断提示
- **Markdown 文件预览**：`.md/.markdown/.mdx` 打开即渲染（`IdeFloatMarkdown` 复用），顶部只有「预览 / 源码」两个按钮（**文件名不在这里重复**，面包屑已经写着）；判定是纯函数 `ideIsMarkdownPath`（有用例）。**内容跟随窗口宽度**：`.iw-md-body` 不能写死 `max-width`（旧版 860px，宽窗口右侧留一大块空白，用户实测反馈），现在是 `width: 100%; max-width: none`，`.iw-md` 左右留 28px；表格本身就是 `width: 100%`，会一起铺满。
- **mermaid 图**：```mermaid（或 info string 直接写 `flowchart TD` / `sequenceDiagram` 等）渲染成 SVG，不再把 `flowchart TD` 当源码显示。`ideIsMermaidFence` 认 `IDE_MERMAID_KINDS` 里的 diagram 关键字；`IdeFloatMermaid` 首次渲染时用 `import()` 从 jsDelivr 取 `mermaid@11`（约 1.6 MB，**不进插件包**，失败自动试 `fastly.jsdelivr.net`），取不到或语法错就退回代码块并显示 `floatMermaidFailed` 提示。配色按 `.iw-root[data-dsh-theme]` 查 `IDE_THEMES.mode` 决定 `dark`/`default`（**不要读 CSS 变量**：切主题时样式表是异步加载的，会读到旧底色把深色图画白）；换主题用 MutationObserver 监听属性变化重画。行内代码的底色取 `--dsw-alias-markdown-inline-code`，**10 套主题都把它定义成 `var(--dsw-alias-bg-layer-3)`**，所以工作区里不会出现「白底白字」

### 4.1.4 Git 分支按钮（参照 IDEA）

项目名右边就是当前分支（脏工作区带一个黄点，领先/落后显示 `↑N`/`↓N`），点开是 IDEA 式弹层——不用为了切分支、提交、推送离开工具栏。

- **徽标**：分支名后面有一个 CSS 三角（打开时旋转 180°），明确告诉用户这里能展开菜单。
- **弹层**：顶部搜索框（打开即聚焦，匹配操作名与分支名）；操作行「更新项目… / 提交… / 推送… / 新建分支… / 合并分支…」，更新项目与推送行在右侧用「↓N / ↑N」胶囊标出落后/领先数量，**提交行在`git.dirty > 0` 时同样只有一枚数量胶囊**（`.iw-git-sync-badge.changes`，提醒色、`title` 写「N 个文件有改动」；没改动才回落到「没有改动」文字——用户要求它和更新/推送一样醒目），合并冲突中多一行红色「中止合并」；下面「本地 / 远程」两组分支（当前分支打勾，本地行右侧只显示上游，远端行不显示日期）。为了在一屏内展示完整列表，不再重复渲染「最近」分组（本地/远程已包含全部分支），行高 24px、分组与搜索区收紧，行盒用 `box-sizing: border-box` 且容器 `overflow-x: hidden`，不会出现没有内容的横向滚动条；分支很多时仍允许纵向滚动。↑↓ 选择、Enter 打开分支操作、Esc 或点外面关闭。
- **分支行操作**：点击整行分支（右端 `›` 只是指示）打开操作子菜单，不再直接签出；菜单在主弹层**右侧**展开（不盖住分支名），右侧放不下才翻到左侧；子菜单列出「更新」「签出」「将 … 合并到 …」「推送」，与主弹层用同一套面板背景/边框/行高。每个本地分支名后直接显示 `↑N`/`↓N` 领先/落后数量，宿主 `info` 用 `%(upstream:track)` 解析，不额外跑 rev-list。签出复用 `switch`（远端分支建跟踪），合并复用 `merge` 并在冲突时直接打开冲突列表，推送可指定本地分支（宿主 `push` 支持 `branch`，不要求先切过去；远端行只能签出/合并）。「更新」对当前分支沿用「更新项目」对话框；对非当前分支调用宿主 `update-branch`：先 fetch 上游，落后且本地无提交时快进；本地也有提交时用 `git merge-tree --write-tree` + `commit-tree` 生成合并提交后原子更新引用，不切工作区；有冲突或正被其他工作树签出时拒绝并提示。打开任意分支行菜单时会把底部 Git 窗口筛选到该分支；在 Git 窗口任意位置（筛选输入框除外）右键打开「Git 操作」菜单，更新/提交/推送/合并/冲突打开的是同一组 `gitDialog`，写操作完成后经 `afterGitWrite` 递增 `gitWindowRev` 让历史刷新。
- **数据**：`state.git` 由 `refreshGit()` 通过 `/dsh-ide/git` 的 `info` 填充；进入工作区、窗口聚焦、手动刷新、每次写操作后读取，默认 4 秒内不重复读。`info` **只读本地 refs、不自动 fetch**，所以「更新项目」对话框打开时先 fetch 再列传入提交（否则刚被别人推上来的提交不会出现）；没有上游的分支用 `git log HEAD --not --remotes` 列「将要发布」的提交（`--not` 之后的 rev 都会被排除，`HEAD` 必须写在它前面）。
- **提交**：勾选文件（默认全选）、写信息、可「修改上一次提交」或「提交并推送」。点文件名/状态或行内空白处会打开该文件的 IDEA 式并排差异页，并自动滚到第一处差异行（列表不是一次渲染完时用 MutationObserver 重定位，不能只算一次 scrollTop）；点复选框只切换选中，不会弹差异。差异页挂 `.iw-overlay-top` 盖在提交对话框上（z-index 95），底层对话框和未保存的提交信息保持不动；Esc 只关差异页。宿主先 `git add -A -- <paths>` 再 `git commit -- <paths>`，只提交选中的文件，别的已暂存内容留在暂存区。
- **推送**：列出领先提交；没有上游时是「发布分支」（`git push -u <remote> <branch>`，优先 origin），成功后写回上游。推送前不自动 fetch（和 IDEA 一致），远端有新提交时由 git 自己拒绝，原文显示在对话框里。
- **更新项目**：先 fetch，展示传入提交与合并/变基单选，再 `git pull --no-rebase`（或 `--rebase`）。冲突时自动进入「Git 合并 问题」冲突列表（顶部横幅提示「合并产生冲突，请先解决」），双击冲突文件进入同一套三栏工具；之后再完成合并并进入推送提示。
- **新建 / 合并**：新建从当前 HEAD 建（可选是否切过去）；合并列出除当前分支及其远端镜像之外的分支，冲突时进入 4.1.5 的冲突列表与三栏工具，不再只弹一行错误。
- **安全**：参数全走 argv；分支名过 `git check-ref-format --branch`，路径过 `safeRelativePath`；网络命令 240 秒超时并带 `GIT_TERMINAL_PROMPT=0`（路由没有终端，不能让 git 等密码）。`routeChangesWorkspace()` 让只读会话只能读（`info` / `conflicts` / `conflict` / `history` / `commit-detail`），`commit` / `push` / `pull` / `merge` / `switch` / `create-branch` / `abort-merge` / `update-branch` / `resolve` / `resolve-side` / `complete-merge` 一律 403 `read-only-session`。
- **不是仓库时整个按钮不出现**（`git.repo !== true`），不占工具栏位置；错误按 `error.code` 翻成当前语言，git 原文附在下面（`git / 可用的错误 / 步骤` 三张映射表都在 `42-git.js`）。

### 4.1.5 合并冲突解决（参照 IDEA Merge Revisions）

合并或更新产生冲突时先弹「Git 合并 问题」文件列表，双击文件进入三栏工具，全部解决后「完成合并」。

- **文件列表**：标题「Git 合并 问题」，列出状态与路径；**读取完成前不显示「所有冲突已解决」，「完成合并」也保持禁用**；双击打开；「不合并」= `git merge --abort`（变基时 `rebase --abort`）；「智能合并」打开选中或第一个文件；「完成合并」在还有未解决文件时禁用。宿主 `complete-merge` / `commit` 还会检查待提交文件里是否残留 `<<<<<<<` / `>>>>>>>`，即使文件已经被 `git add` 也拒绝提交。合并进行中，弹层里也会出现「解决冲突…（N）」与「完成合并…」入口。
- **三栏模型（IDEA Merge Revisions）**：中间结果**从 base revision 开始**，不是从空占位开始；左右栏每个相对 base 的 change 都能单独接受/忽略，两侧改到同一段的 change 归为冲突组（`41-merge.js` 计算，宿主返回的冲突块不再驱动结果）。中间栏是**可编辑的语法高亮编辑器**：`textarea` 透明文字叠在带语法色的 `pre` 上，行号独立一列，行内滚动同步；冲突 base 行红底，接受后的行按相对本地的 diff 染绿/蓝。左右栏的**未解决冲突块整块红底，靠结果一侧有红色竖条**；点过任意一侧后红底立即消失，恢复新增绿 / 修改蓝的 diff 色，同时在**被选中侧的版本块**与**结果栏对应的行**画同一圈红色线框（`ideMergeResult` 返回的 `origins`，按侧记录 start/end），再用一层 `pointer-events: none` 的 SVG **淡化虚线框**把来源块与结果行圈起来，并只用一条细弧线连接两个框（不画箭头和实心圆点）（滚动任一侧或结果栏时重新测量）；接受两侧时两侧块各自有框、各自连线。左右栏只画本侧文件，不插 base 的删除行占位，避免同一段代码在左右重复出现。三栏垂直滚动联动：滚结果栏会按可见行同步左右两栏，滚任一侧也会同步结果与另一侧；同步按行位置而不是像素比例。三栏都不自动换行，长行横向滚动；左右栏的行号/操作窄栏固定不动，只有代码列横向移动。
- **操作**：本地栏 `× >>`、远程栏 `<< ×`，行号与按钮共用内侧 52px 窄栏（本地在最右、远程在最左），普通行只显示行号，没有整列空白；行号/按钮是独立的固定窄栏，不随代码横向滚动；代码列单独横向滚动，长行保持单行、不换行。点 `>>` / `<<` 后变成 `↺`，撤销后才重新出现。非冲突 change 也有同一组按钮；顶部「应用不冲突的更改」一次应用所有非冲突 change，「还原所有选择」清空决策和手动编辑。
- **手动编辑**：中间栏可直接改；一旦手动编辑，左右栏按钮先锁定（避免决策覆盖手改），点「还原为自动结果」回到模型结果后再继续接受/忽略。`应用更改` 优先写入手动编辑后的文本。这是与 IDEA「边编辑边接受」的已知差异（IDEA 用编辑器 range 跟踪，当前实现是安全锁）。
- **未逐侧处理时不能应用**：每个冲突块的本地方块和远程方块都必须点过接受（`>>`/`<<`）或忽略（`×`）；只处理一侧时，另一侧继续保持红底。此时「应用更改」仍可点击，会提示「当前合并中依然有冲突未解决」并自动跳到行号最小的未处理冲突。
- **应用/完成**：所有冲突都至少点过一次（或手动编辑）后「应用更改」可用；宿主写回并 `git add`。二进制文件整文件「使用本地版本 / 使用远程版本」；四份文本合计超过 1.5 MB 时提示在终端解决。列表无未合并文件后「完成合并」：merge 执行 `git commit --no-edit`，rebase 执行 `git rebase --continue`。完成后面向用户的下一步提示框会明确「本地提交已完成，不需要再提交」，并给出「推送… / 发布分支」和「稍后处理」，不再只留一条容易被忽略的通知。
- **宿主动作**：`conflicts`、`conflict`、`resolve`、`resolve-side`、`complete-merge`、`abort-merge`；前两个只读，其余 403 `read-only-session`。

### 4.1.6 Git 窗口（代码工作区底部）

把原 `dsh-git-window` 的工具窗融合进代码工作区，不再依赖另一个插件：

- **默认打开，但可以在设置里关掉**：设置 → 代码工作区 → Git 窗口 → 「显示 Git 窗口」（`gitWindowDefault`，默认开）。进工作区（`openPanel` / 沉浸 effect）与换工作区都按这个偏好决定要不要展开。底边可拖高，限制 140px–55vh。
  - **两个状态别混**：`gitWindowDefault` 是持久化的「默认」，`gitWindowOpen` 是当前是否展开的运行时状态。`⌥1` 只改后者，**不会把设置悄悄改掉**——用户关掉设置后按一次快捷键打开，下次进工作区仍然是关的（用户要求：设置关掉就是「默认不打开」）。设置页那个 chip 读写的是 `gitWindowDefault`，点完立即同步 `gitWindowOpen`，用户马上看到窗口开/关。
- **默认只占代码工作区；「脱离」是设置里的一项**：`gitWindowDetached` 默认 `false`（嵌在面板底部），开关在「设置 → 代码工作区 → **Git 窗口** → 脱离代码工作区」（`59-gesture-settings.js` 的 `git` pane，chip 开关）。打开后它变成一条**常驻底栏** `IdeGitWindowOverlay`——挂在 `shell.overlay`、order 55、`position: fixed; left/right/bottom: 0`，**切到对话、数据窗口或别的面板，它都还在同一个位置**。形状与停靠态一致（不圆角、不浮起、不拖动位置），高度继续用 `gitWindowHeight`，拖上边缘照样能调；在设置里关掉即收回代码工作区。`⌥1` 在两种形态下都是开关（只隐藏，`gitWindowDetached` 不改），关掉 DSH 重开还按偏好恢复。
  - **开关只在设置里，不要放回窗口头部**：这是长期生效的模式，窗口头一个顺手就能点到的按钮会让人以为只是一次性动作（用户明确要求挪进设置，原来的 `IdePopoutIcon` / `IdeDockIcon` 两个图标已随按钮删除）。
  - **必须挂 shell 层**：代码工作区的面板会裁掉自己的子元素、而且只占中栏——「其他页面也留在底部」只有挂在面板外才做得到。代价是内嵌与脱离是两个组件实例，切换时历史重读一次、选中项清空。
  - **不要再做成浮窗**：用户要的是「一直在底部」，不是可以拖着走的独立窗口（踩过：第一版做成了 `position: fixed` 的可拖动浮框，被要求返工）。所以没有位置状态、没有拖表头、没有右下角缩放，`gitWindowBox` 一类的东西也不要再引入。
  - **高度只夹取、不记忆第二份**：`ideGitBarHeight(state)`（`10-core`）把 `gitWindowHeight` 按视口再夹一次（下限 140、上限 min(55vh, 视口-160)），窗口变小后不会把底栏压到看不见。`test/harness.mjs` 的「Git bar」段锁住它，改规则要同步改用例。
  - **让位要让整个应用让，不是只让面板**：底栏是 fixed 覆盖层。只给 `.iw-root` 加 padding 时，DSH 自己的左侧栏（账号/设置入口）、右侧栏和底行照样被压在底栏下面（用户实测：设置按钮被挡）。正确做法是给外壳那一层加 `padding-bottom`——`[data-shell-overlay]` 的父元素就是撑满窗口的 grid（`sidebarCol` / `centerCol` / `rightbarCol` / `bottomRow`），加完之后三栏一起上移、底行正好落在底栏上沿。`IdeGitWindowOverlay` 用 effect 写入并在卸载时还原；找不到外壳结构时退回 `html[data-iw-gitbar="panel"]` + `.iw-root { padding-bottom }` 这条兜底规则。
  - **配色必须跟工作区主题走**：底栏挂在 `shell.overlay` 上、**不在 `.iw-root` 里**，主题变量不会自己继承过来——不处理的话它用的是 DSH 全局 token，和面板里的窗口对不上（用户要求修）。做法是外层 `.iw-gw-shell`（`display: contents`，不产生盒子）带 `data-dsh-theme`，底栏和它补的弹层都从它继承。主题文件的选择器是 `[data-dsh-theme="<id>"]` 属性选择器，不绑定 `.iw-root`，所以任何挂载点带上这个属性就能套用整套配色。
  - **字号与行高直接用 idePublishFont 那一份，不在 JS 里重算**：`idePublishFont` 已经把 `--iw-font-mono` / `--iw-font-size` / `--iw-font-line-height`（后者是算好的像素值）写在 `:root` 上，同一份数据还走 `dsh-ide:font` 事件与 `localStorage['dsh-ide:font']`——那两条是给**别的插件**（不同 bundle）用的，同插件内的组件读变量或 store 就行，别去监听事件维护状态。底栏继承得到 `:root` 的变量，只是 `.iw-gw` 用的是面板的变量名，所以 `.iw-gw-shell` 里做两行 CSS 映射即可：`--iw-code-font-size: var(--iw-font-size, 12.5px)`、`--iw-code-line-height: var(--iw-font-line-height, 20px)`。设置一改 `:root` 变量就更新，CSS 自己级联，**连重渲染都不需要**。
  - **弹层和对话框统一由这一层渲染，面板不再画**：差异 / 历史 / 选择器弹层（`IdeTreePopup`）与 Git 的更新 / 提交 / 推送 / 合并 / 冲突对话框（`IdeGitDialog`）都挂在 `IdeGitWindowOverlay` 里，`40-panel` 里那两处已经删掉。原因**不是**「面板不在就没人画」（脱离态点按钮没反应），而是**层级**：`shell.overlay` 整层压在代码工作区面板之上，面板内的 `position: fixed` 弹层 z-index 再大也出不来——差异窗口的下半截会被这条底栏盖住（用户实测截图）。放到 shell 层才和底栏同一个坐标系，弹层自然盖在底栏之上。因此 `visible === false`（停靠态 / 窗口关掉）时**仍要渲染这两个**，只在三者都没有时才返回 null。
  - **底栏里的右键菜单要走视口边界**：`useMenuPlacement(x, y, width, viewportOnly)` 的第 4 个参数为 `true` 时不再用 `.iw-root` 的矩形夹取——底栏在面板之外，否则菜单会被挤到面板里、离鼠标很远。
- **快捷键**：`dsh-ide-window.git-window` 与 `dsh-ide-window.terminal`，macOS `⌥1` / `⌥2`，Windows/Linux `Alt+1` / `Alt+2`（用 `alt` 修饰符，**不是 Shift**——Shift+数字在输入框里还要打字符）。不在工作区时先打开工作区并展开窗口——**但脱离开启后不跳转**：它已经是全局底栏，`⌥1` 只在当前位置开关它（悬浮球那颗 Git 钮同理，`toggleGit` 里同样判 `gitWindowDetached`）。设置页自动列出，可改键；悬浮球橙色 Git 钮上的 `⌥1` 键帽会实时跟随绑定变化。第二颗圆钮是终端，`⌥2` 打开悬浮卡的终端面；终端需要当前会话有**完全权限**，否则圆钮禁用、标题说明原因，快捷键弹提示「当前会话需要有完全权限，才可以操作终端」。剩下两颗空位预留 `⌥3` / `⌥4`。圆钮上的键帽都实时跟随绑定变化。
- **操作结果就地显示在窗口头部**：更新 / 提交 / 推送 / 合并的结果（成功也显示，失败带原因）显示在**标题右边那块空白**里（`.iw-gw-flash`，占 `spacer` 的位置，不额外占一行、不撑高头部）——成功绿、失败红、提醒黄，跟着 `state.liveNotice` 的 4.2 秒一起消失；最多两行，长文本截断后 hover 看全文。**不要只依赖面板的状态栏 toast**：脱离态下面板根本不在页面上，用户点完按钮会以为没反应（用户反馈）。**也不要浮在三栏上方**——用户明确要求「消息在左边这里显示」，指的就是头部那一行。成功文案要带数量：`gitPullDone` / `gitBranchUpdated` 的 `{count}` 取自宿主返回的 `behind`（更新前落后多少个提交），不是拍脑袋写的 1 条。
- **更新对话框的三段状态要分开说**：打开时先 `fetch` 只是**检查远端**、不改本地，按钮必须显示「检查中…」（`gitChecking`），正文写清「正在检查远端更新（不会改动本地文件）」——写成「执行中…」会让用户以为它已经在更新了，而实际在等网络（用户反馈「它自己先执行一次更新又不跳回去」）。fetch 完成且 `behind === 0` 时主按钮直接变「已经是最新」并禁用，不让用户反复点；只有 `behind > 0` 才回到「更新…」可点。
- **左右两栏可以拖宽**：分支树与提交详情之间各有一条 6px 分隔条（透明，hover 变品牌色、光标 `col-resize`），宽度记在 `gitWindowLeftWidth` / `gitWindowRightWidth`（默认 210 / 318，随偏好持久化）。拖拽时按容器宽度夹取，**中间那栏至少留 324px**（320 加上两栏各 1px 分隔线的取整余量），否则提交信息会被挤成一列字；CSS 侧还有一层 `min(var(--iw-gw-left, 210px), 42%)` / `min(var(--iw-gw-right, 318px), 48%)` 兜底，窗口变窄时两栏自己收缩。分隔条宽 6px、左右 `margin: -3px`，净占位 0，不会把中栏挤掉 6px。
- **排版**：窗口内所有文字（分支、提交、详情、按钮）统一使用代码工作区的 `--iw-font-mono` / `--iw-code-font-size` / `--iw-code-line-height`；代码字体或字号一改，Git 窗口立即跟随，行高也按字号放大，不写死 11px。
- **内容**：左侧分支树（全部分支 / 本地 / 远程，当前分支打勾，ahead/behind）；中间提交图 + 提交信息 / 作者 / 日期；右侧提交详情、改动文件。点文件打开 IDEA 式并排差异窗口：左旧右新、双行号、增删/修改底色与语法高亮，取整份文件上下文；左右两栏各自横向滚动、行号固定不串栏；有未提交改动时顶部出现「本地变更」行。
- **联动**：工具栏分支菜单打开某分支行时，`gitWindowBranch` 跟着切到该分支；分支切换成功后也同步。Git 窗口头部不再放写操作按钮；**右键菜单只挂在左侧分支树栏**（`.iw-gw-branches` 的 `onContextMenu`），提交列表、提交详情、头部右键都不弹——提交列表里右键是选文字 / 复制提交信息的场景，弹一屏 Git 操作会把内容挡住（用户要求，别再挂回 `.iw-gw` 根节点），更新 / 提交 / 回滚 / 推送 / 合并 / 解决冲突直接打开 `42-git` 的同一组对话框；**右键落在某个分支行上时菜单第一项是「签出 <分支>」**（分支行带 `data-branch`，`openContextMenu` 用它认出目标；当前分支不显示这一项）。签出走宿主的 `switch`：本地分支直接切，远程分支自动建跟踪它的本地分支，结果照例进头部结果条；完成后 `afterGitWrite` 刷新历史和分支。菜单位置复用 `useMenuPlacement()`（不自己算 `Math.min`），点击菜单外或 Esc 关闭。
- **回滚未提交改动**：分支树右键菜单的「回滚…」打开 `IdeGitRollbackDialog`，列出 `git.files`（当前分支的已暂存、未暂存、未跟踪条目），默认全选、可勾选、点行看差异；确认调宿主 `rollback`。宿主用 `git restore --source=HEAD --staged --worktree` 同时恢复暂存区与工作区，未跟踪条目走 `git clean -f -d --`，重命名用 `parseStatus` 的 `oldPath` 连旧路径一起还原；选中的路径已无改动时返回 `git-rollback-stale`。`git.dirty === 0` 时菜单项禁用（灰掉）。写操作完成走 `afterGitWrite`，成功通知显示回滚文件数。
- **数据**：提交历史走 `/dsh-ide/git` 的只读 `history`（`ref` 为空看 `--all`），提交详情走 `commit-detail`；两者都在 `GIT_READ_ACTIONS`，只读会话可读。写操作仍然只走既有路由，权限规则不变。
- **边界**：只做只读历史浏览与共享动作，不把原插件的中央差异面板、多仓库下拉和独立右键菜单整体搬过来；差异改用现有 patch 路由驱动的并排窗口：每栏独立横向滚动、行号固定，两栏内容不互相覆盖。

### 4.1.7 右侧栏代码工作区（从会话进入）

从 DSH 会话里的文件卡片、交付文件卡或文件地址进入时，不再把中栏从对话抢走，而是在 DSH 右侧栏打开「代码工作区」页面标签：

- **页面标签**：`sidebarRightTabs.register({ id: 'dsh-ide-window:workspace', kind: 'dsh-ide-window-workspace' })`（无 `patterns` 的页面类型，只由本插件打开）；主体注册在 `sidebar.right.pane.tab`，key 同 id。出口 `openSidebarWorkspace(path, options)` 放在 `90-apply.js`，用 `sidebarRight.openTab(kind, { params })` 打开。`navigation.revision` 变化代表下一次打开，主体据此 `store.openAt(path, line)`；`revealChange` 时再查 `/dsh-ide/diff` 落到第一处改动。
- **不接管中栏**：主体复用 `IdePanel`，但传 `surface: 'sidebar'`、不传 `onEnter`，所以不会 `selectPanel(IDE_PANEL_ID)`、不隐藏 DSH 左导航、不打开悬浮卡、不调用 `enter()`；中栏的页头入口、`⌘2`、左下角入口仍打开原来的中栏工作区。
- **默认只展示代码页**：侧栏有独立的 `sidebarTreeVisible` / `sidebarGitWindowOpen`（默认 `false`，不持久化），与中栏的 `treeVisible` / `gitWindowOpen` 分开；工具栏的目录树按钮、Search Everywhere 的目录树动作和 `⌥1`（`Alt+1`）在侧栏挂载时操作的是这份侧栏状态。Git 窗口关闭按钮也只关侧栏这一份。`IdePanel` 的语言服务安装引导只在 `!sidebar` 时自动弹出，不盖住侧栏代码页。
- **其它功能照常**：标签页、面包屑、代码导航、右键菜单、搜索、主题、状态栏、Git 分支徽标等复用代码页组件；侧栏服务缺失或 `openTab` 抛错时回退原来的中栏打开行为。`sidebarViews` 记录挂载数量，`enterSidebarView` 每次挂载重置侧栏的两个开关，卸载时递减。

### 4.2 语义导航（LSP：dsh-lsp-java）

> 默认语言服务器是 [`dsh-lsp-java`](https://www.npmjs.com/package/dsh-lsp-java)：只读的 npm 包，tree-sitter 建索引、索引在工作区外，只实现定义/引用/实现/悬停四个操作，**不需要账号、不需要授权**。
- **Kotlin 走同级的 `dsh-lsp-kotlin`（只读、tree-sitter 索引的 npm 包）**：目录里 `id: 'kotlin'`、`langs: ['kotlin']`（`ideLangOf` 把 `.kt` / `.kts` 都映射到 `kotlin`），使用通用 `lsp-install.md` 模板；配置片段是 `<node>` + `<prefix>/dsh-lsp-kotlin/bin/dsh-lsp-kotlin.mjs --stdio`，扩展名 `.kt` / `.kts` → `kotlin`。它和 `dsh-lsp-java` 同构：四个只读操作 + 文件大纲，索引默认 `$DSH_HOME/lsp-data/dsh-lsp-kotlin`，不写工作区；不需要 JDK、不跑 Gradle/Maven、只看工作区源码（语法层启发式：不做泛型替换，没有补全/诊断，不查 stdlib / 外部 jar）。`/dsh-ide/symbols` 的 `SYMBOL_PACKAGES` 已加 `.kt`/`.kts` → `dsh-lsp-kotlin`（客户端 `ideWithSnippets` 的扩展名门控也含 `kt|kts`），调用链的方法归属可用它的大纲。`/dsh-ide/lsp-update` 仍只认 `dsh-lsp-java`，未接 Kotlin 的更新。
- **双击**判定「是不是声明」的关键**不是**看有没有 `(`，而是看名字前面是不是一个**返回类型**：`private void foo(` / `Resp detail(` 算声明；本类里的裸调用 `        foo();`（前面只有缩进）、`page = service.foo(`、`service.foo(` 都不算——之前的正则在裸调用上误判为声明，导致双击本类方法只提示「当前位置就是定义」而不跳转
- **双击**三义：① 访问器 → 跳字段（访问器语义由 LSP 解析）；② 接口/抽象方法声明 → 跳实现（没有就文本扫，多个弹选择）；③ 调用/具体方法 → 跳声明（文本兜底 / jar）。字段与具体方法声明原地不动，绝不因同名跳别处。**⌘+单击** → 实现 / 调用方弹层；**⌥+单击方法名** → 调用链（向上递归「谁调用了它」，思维导图浮层，点节点跳转）；**Alt+单击（调用链）打开用法树**：模块 → 包 → 类 → 方法（带参数类型的签名）→ 每个调用点（行号 + 片段），分组节点可折叠，计数按出现次数；**调用链里不列 import**（import 不是调用点，树里过滤掉；引用列表照旧保留，那确实是引用），所以调用链标题的次数会比引用列表少（23 → 17）；**⌘+单击的引用列表保持平铺**（用户明确要求：只改调用链，别动引用列表窗口），树只在 `showChain` 传 `options.tree === true` 时挂上；**不再递归向上爬祖先**——旧 `66-callchain.js` 的递归链代码保留但未挂载（`showChain` 直接复用 `showUsages`），确认一段时间无回滚需求后删除；每个用法行点击跳转；**实现方法会顺着 `implements` 找到接口里的同名方法，把接口调用方一并纳入调用链、用法计数和 ⌘+单击的调用方列表**（否则实现方法永远显示 0 用法）；手势在设置里用**下拉**选择（双击 / ⌘+单击 / Ctrl+单击（仅 macOS）/ ⌥+单击，三个动作互斥）
- 跳转成功后消息提示显示 `→ 文件:行 · 查询 xms · 载入 yms`
- **Mapper 方法 → XML 语句**：MyBatis 接口方法在 Java 里没有方法体，声明点击原先只会说「当前位置就是定义」。现在双击（或声明跳转）`@Mapper` / `*Mapper.java` 接口里的方法时，会去工作区找对应 mapper XML——**先按 `namespace="<包名.类名>"` 精确匹配**，找不到再按同名 `XMapper.xml`——然后跳到 `id="方法名"` 那一行（`<select>`/`<update>`/`<insert>`/`<delete>`/`<sql>` 都算）。找不到语句才退回原来的提示，绝不会跳到别的方法。判定是纯函数 `ideMapperLooksLikeMapper`（要求 `interface` 且带 `@Mapper` 或以 `Mapper` 结尾），正则由 `ideMapperStatementPattern` 生成，两者在 `test/harness.mjs` 里有用例
- **用法树（调用链）的图标与字号**：`IdeUsageTreeNode` 每个分组头都要带图标——`module`/`package` 用 `IdeFolderIcon`（按展开状态变体）、`class` 用 `IdeEntryIcon`（Java 走 `C/I/E/@/R` 徽标，其它语言走文件徽标）、`method` 用 `IdeMethodIcon`（新加的 `m` 圆环，`05-icons.js`）；只靠文字分不出这三层（用户反馈）。倒三角 `.iw-usage-caret` 用 13px/14px 宽、`label-secondary` 色，别缩成 10px；分组标签、方法签名、代码片段统一 12.5px，和正文一致
- **调用点的归属优先问语法树，正则只是兜底**：`ideWithSnippets` 先按文件请求 `/dsh-ide/symbols`（`dsh-lsp-java` ≥0.0.3 的 `flatSymbolsOfSource`），用 `ideEnclosingSymbolOf(symbols, line)` 取「包含该行、范围最小」的方法/构造器/初始化块/字段。字段初始化器里的调用显示字段名，静态块显示「（初始化块）」。只有服务器太旧、没装、或语言没有解析器（目前 Java/PHP 之外）时才退回 `ideEnclosingDeclaration`（正则扫描）；PHP 的顶层函数（`function`）与常量（`constant`）也算归属——正则对嵌套泛型（`DataResponse<PageRespVo<X>>`）、跨行签名会漏，这正是当初把第 47 行误归到「字段或静态块」的原因（用户实测）。`ideDeclarations` 里的尖括号抹平保留着，是给兜底路径用的
- **用法树的分组信息**：`ideWithSnippets` 给每行补 `module/package/className/method/methodLine`（`ideUsageFileParts` + `ideEnclosingDeclaration` + `ideMethodSignatureOf`，签名跨行也能拼全参数类型；import/package/字段用 `methodScope` 标记，界面文案由 `usagesGroupImport` / `usagesGroupPackage` / `usagesGroupFields` 翻出来，**不要再把中文标签写进数据里**），`ideGroupUsageRows` 只分组不递归，计数按出现次数，和标题「引用 (23)」同一口径
- 注解类型名（`@OperateLog`）可点击；注解属性（`@Log(name=…)`）跳到注解类型里的 `name()` 声明——**先在工作区找同名注解文件**，找不到才去 jar 源码（工作区里被编辑的注解才是真身，jar 副本是被 `mvn install` 出来的）
- **类型名双击**（类/接口/枚举/record/注解）→ 工作区里 `class|interface|enum|record|@interface <名字>` 的声明文件，其次才是依赖 jar 源码；jar 没有 `-sources` 时提示「该 jar 没有源码」（不反编译）。工作区里的类绝不能再被同模块的 sources jar 副本抢走
  - **类型位置不会被当成「方法声明」**：`extends ServiceImpl<…>` 这种行在 `ideIsMethodDeclaration` 眼里长得像「返回类型 + 名字」，于是双击类名会走「跳实现」分支——而对一个类来说 `goToImplementation` 返回的是**所有子类**（踩过：弹出「声明 (50)」一屏 Repository）。所以跳转前先过 `ideTypePositionAt`（`extends`/`implements`/`class`/`interface`/`enum`/`record` 之后、泛型参数位置、`new X` 之后都算类型位置），类型位置直接跳过实现兜底，走「类型 → 工作区文件 → jar 源码」那条链
  - 语言服务层的兜底也加了开关：`ideLspDefinition(..., { implementationFallback })`，只有**方法声明**才允许 `goToDefinition` 为空时退到 `goToImplementation`
- **Java 专属兜底必须过语言门控**：`ideIsMethodDeclaration`、`ideTypePositionAt`、`ideTextual*`、`ideContract*`、Lombok 字段检测、jar 查找都只对 `ideJavaFallbacksApply()` 为真的路径执行；`ideTextualTypeReferences`、`ideContractReferences`、Code Vision 的接口引用补全各自也带门控，非 Java 文件只接受语言服务的语义结果。
- **调用链只对方法，不降级为引用列表**：`showChain` 先判方法；普通字段没有调用链，**只有 Java 文件才会启用 Lombok 字段检测**，带 Lombok 的字段会查询生成访问器（如 `@Data` → `getX/setX`）的调用方，查不到才提示生成的访问器；类型提示类型没有调用链；方法没有调用者时提示「当前方法没有被调用」。`#jar#` 源码标签没有语义索引，调用链和引用都直接提示这一点。普通引用仍走 ⌘+单击。
- **LSP 返回的外部 jar 源码位置要落成 jar 标签**：`dsh-lsp-java` 会把外部类型和 Lombok 继承字段解析到 `/tmp/.../jar-sources/...` 的外部 URI，这不是工作区路径，`openAt` 打不开。现在所有这种位置统一走一个分支：`ideJarFqnOfLspSource(location)` 非空 → 普通调用点先按原规则尝试实现，类型位置和访问器不试 → `openLspJarLocation(location)` → 从路径取 FQN → `/dsh-ide/jar` → `openJarSource`。不再按访问器/typePosition 拆多条 jar 分支（原来的 `openLspJarField` 已删除）；这不是 IDE 侧语义解析，不要在客户端沿 `extends` 猜字段。
  - **多候选弹层选中 jar 行也走同一入口**：`pick(path, line)` 先试 `openAt`，失败且路径是 `jar-sources` 时调用同一个 `openLspJarLocation`，不能只报 `jumpFailed`（`JSONUtil.toJsonStr` 等重载会返回多条定义，点候选行就是这条链）。
- **jar 里的接口/继承方法不能拿文件顶部冒充结果**：LSP 没有给出位置而走文本兜底 `openFromJar` 时，只有找到方法声明且方法有方法体（或点击的是声明）才打开 jar 源码，否则提示「未找到定义」，不能打开接口文件开头。**LSP 已返回 `jar-sources` 位置时是精确结果**，统一分支会直接按该行打开（如 Feign 的 `StyleFeign.save`）；不要因为接口方法没有方法体而把它丢掉。
- 定义在依赖 jar 内时 → 自动去 sources jar 找源码（含「跳过 javadoc 里的 `{@link #x()}`」判定）
- **jar 源码标签（`#jar#<全限定名>`）里也能导航**（这是合成路径，不是工作区文件）：
  - **绝不把合成路径发给语言服务**：`ideLspQuery` 对含 `#jar#` 的 `filePath` 直接抛 `lsp-jar-source`（不发请求、不写日志），`ideLspDefinition`/`ideLspBrowse` 也先判 `startsWith('#jar#')` 跳过语义查询。以前会回 `LSP_UNAVAILABLE — no LSP provider handles …`，界面再误报「代码导航不可用」（用户实测）。
  - `ideJavaFallbacksApply` 把 jar 路径也当 Java；`store.readLines` 对 jar 路径返回标签内存里的文本（文本兜底要读点击所在行）；`ideClassName` 对 `#jar#` 取全限定名最后一段。
  - 点类型：工作区声明 → **同包/import 补全 FQN 后去 sources jar**（同包类型没有 import，按当前文件的 `package` 拼）；JDK 类型（`java.`/`javax.`/`jdk.`/`sun.`）直接提示「没有源码」，不去扫三千个 jar；命中的就是当前标签时用 `store.revealJarTab` 滚到行，不走 `openAt`。
  - 点方法：接收者类型先看字段/局部变量，再看**方法参数签名**（`ideParameterTypeOf`；`AnnotationMetadata importingClassMetadata,` 这种行首不是声明的写法）。
  - ⌘+单击：方法走文本调用方，类型/字段走 `ideTextualTypeReferences`（整词扫 Java 文件，排除声明行），弹层标题用「引用/调用方（文本匹配）」；文本兜底也空时提示「依赖源码里只做文本匹配」，不要写「等索引完成」。
  - **注解属性**（`@interface X { String[] value(); }`）不是被调用的方法：`ideTextualAnnotationUses` 按注解名找工作区里的 `@X(...)`（简单名与全限定名都认），标题读「引用（文本匹配）」；**不要**按方法名找 `value(`（踩过：`captor.getValue()` 被当成 `@EnableFeignClients` 的 80 个调用方）。
    - **只列真正设置了这个属性的使用点**：`ideAnnotationBlock` 跨行取出注解参数区块（跳过字符串、支持嵌套括号），`ideAnnotationSetsAttribute` 判断有没有 `属性 = `；`value` 允许简写（参数里没有 `名字 =` 时算）。点 `bizNo` 时 `@OperateLog(operateType = …)` 不能算它的用法（用户实测反馈）。
    - **列号按原行算**：grep 回的是 trim 过的行，缩进的方法级注解要从原行的 `@` 开始扫，否则找不到参数区块（踩过：缩进 4 格的 `@OperateLog(` 一个都匹配不上）。
  - **注释不算代码**：所有文本兜底（调用方、类型引用、实现方、注解用法）都先 `ideIsCommentLine` 跳过整行注释（`//`、`/*`、`*`、`<!--`），行内匹配用 `ideCodeOnly` 剥掉行尾 `//` 注释（字符串里的 `//` 保留）。Javadoc 里写的 `@OperateLog(...)` 不是用法（用户实测反馈）。
  - **Lombok 访问器语义只在 LSP**：IDE 不再猜字段；LSP 返回的外部 `jar-sources` 字段位置也走统一的 `openLspJarLocation` 映射成 jar 标签。不要重新引入 `openAccessorProperty`、`ideAccessorField`、`ideAccessorReferences`、`ideBeanFieldName` 或 `allowAccessors` 这类兜底；LSP 没答案就如实提示「未找到定义」。
  - 65-lsp **不跨片段调用** 30-code 的组件 helper：声明判定用本文件内的 `ideLineDeclaresMethod`（同形逻辑）。跨片段的函数声明在浏览器里出现过 `xxx is not defined`，注释里记一笔。
  - **注解属性只在属性真的存在时才打开**：`@Import(Foo.class)` 里的 `Foo` 是类型实参，`openAnnotationAttribute` 在 `ideAttributeLineIn` 找不到时必须 `return false`（踩过：点 `MapperScannerRegistrar` 打开了 `Import.java`）。
  - jar 标签**不进视图持久化**（`saveView` 过滤、`restoreView` 跳过旧数据）：下次会话没有原文可恢复，恢复出来只是一个读不出来的假文件。
- 兜底链：LSP → 注解属性 → **工作区内文本声明**（声明形状 `类型 名字(` 的 grep，避免常见名撞上 200 条上限）→ import FQN → jar 源码 → 文本提示。工作区那一步按「接收者声明类型」锁定同名文件（`ideDeclaredType` 容忍 `private final` 修饰符），再按 `ideIsMethodDeclaration` 排除调用行；接收者由 `ideReceiverChain` 解析——返回**点号链的最左段**（`OrderStatusEnum.TO_PURCHASE.matches(...)` → 取 `OrderStatusEnum`；`field.method(...)` → 取声明类型）；**链式调用换行时（上一行是接收者、本行以 `.` 开头）会往上找 16 行**，这是 `.listByPaymentTradeNos(...)` 这类写法能找到声明的前提；没有接收者时只认本文件里的声明，绝不取工作区里第一个同名方法。它排在 jar 之前，因为工作区文件才是真正的源码
- **jar 源码扫描上限**：设置项（默认 3000，范围 100–20000），随 `/dsh-ide/jar` 请求以 `budget` 传给宿主，宿主再用 `jarBudgetOf()` 夹一次（非法值回落默认，超过上限截断）；安装引导第 5 步让用户装完顺手确认一次。
- **jar 源码扫描上限统一**：不再有第二个「语言服务源码 jar 扫描上限」输入。`jarBudget`（设置 →「依赖与源码」，默认 3000，范围 100–20000）同时是 `dsh-lsp-java` 的 `sourceJarBudget`：`store.setJarBudget()` 更新本地偏好后异步调 `/dsh-ide/lsp-budget` 的 `set`，`apply()` 启动时也把当前 `jarBudget` 同步一次（值相同则不写配置）；`set` 走 DSH 的 `configEditor.edit()` 修改 `lsp-stdio` 的 `servers.java.initializationOptions.sourceJarBudget`（不能手写 profile），只有值变化才由 Loader 重启语言服务。客户端同步失败用 `settingsJarBudgetLspSyncFailed` 提示；这是应用级设置，故和 `plugin-update` 一样跳过 `scopeRefusal`。
- **Maven 仓库位置**：发版给别人用的时候**不假设** `~/.m2/repository`——`/dsh-ide/jar` 每次请求按「插件设置 `mavenRepo` → `~/.m2/settings.xml` 的 `<localRepository>`（先剥掉 `<!-- -->` 注释，否则会读到模板里的 `/path/to/local/repo`，且要求路径真实存在）→ `~/.m2/repository`」解析，查找缓存按 `仓库|类路径` 记录；仓库不存在时返回 `{found:false, reason:'missing-repository'}`，界面提示「Maven 本地仓库不存在: <路径>」。设置项在插件设置里，留空=自动检测；**下面一行直接显示实际在用的路径**（来自 `/dsh-ide/doctor`），目录不存在时变黄标「目录不存在」——placeholder 太淡，不能当检测结果
- **Git 追溯注解**：代码左侧（git 变化条 / 行号）右键 →「使用 Git 追溯注解」，逐行显示 `日期 作者`，相邻提交交替底色；同一项可关闭。宿主路由 `/dsh-ide/blame` 一次解析整份文件；缓存按 `root|path|version` 且有 30 秒 TTL，注解开启时在「打开注解」与「窗口聚焦」时强制重读，**不跑定时器**（提交不改内容，不能靠 change 事件）；未提交行（零提交）显示「未提交」。注解开启时隐藏行尾 Code Vision。状态在 store 的 `annotate`（`path → true`）与 `codeMenu`
- **LSP 报错要说清楚**：`LSP_SERVER_ERROR` 这类错误其实是服务器返回的 JSON-RPC 错误，消息提示会带上服务器自己的话和操作名（`LSP_SERVER_ERROR — … (-32601) (findReferences)`）；错误的文本里出现 `-32601`/method not found/not supported 时，该操作会被记为「服务器不支持」并在本次会话内跳过，改用文本匹配并提示「当前语言服务不支持这项查询」，不再反复弹错误横幅
- **用法计数口径**：服务器按「出现次数」返回（`X x = new X()` 一行两处），弹层列表按行合并（`ideLocationKey` = `path:line`），标题和弹层头部显示的是**出现次数**（`引用 (23)`），行尾对同一行多处标 `×2`。`ideUsageRows()` 负责合并与计数，`ideWithSnippets()` 必须把 `uses` 带过去；声明行本身不计入用法（被点的那一行跳过）。类型/字段场景标题用「引用」（`tabUsages`），方法场景仍是「调用方」（`tabCallers`）。
- **用法弹层可缩放、可 Esc、片段高亮**：右下角拖拽调整大小（默认 500×340，范围 360–1200 × 180–900），松手存偏好 `usageWidth`/`usageHeight`，下次打开沿用；Esc 关闭（弹层 `onKeyDown` + window 捕获双保险，`stopPropagation` 防止下层再处理）；行内代码片段走 `ideUsageSnippet()` 按 `ideLangOf(path)` 分词渲染 `.iw-*` 颜色类——不要再直接渲染纯文本，否则关键字没有高亮。
- **被查的符号在片段里加粗高亮**：`ideUsageSnippet(text, path, needle)` 按整词（`\b`）把 `needle`（弹层的 `popup.name`）切成 `.iw-usage-hit`，**加粗 700 + 正文主色（`--dsw-alias-label-primary`）**；命中片段保留原语法色类（`iw-usage-hit iw-fn`）以便其他样式生效。**不要铺背景色/描边**——用户明确说色块看着脏；弹层、用法树（调用链）两条路都传 `needle`，所以平铺列表与树都强调。
- **调用方列表里不能出现声明行**：`findReferences` 会把声明一起返回（接口自己的签名行、另一个类的 override 签名行），契约合并（点实现方法时顺带问接口）会把它们混进 references；生成调用方前用 `ideReferenceIsDeclaration` 按行判断并剔除（形状同 `类型 名字(`），否则弹出层会出现「接口 selectPage 是实现的调用方」这种明显错误的行
- **用量兜底（LSP 无结果时）**：调用方只认同名**调用**（排除声明行）、非静态方法只认 `接收者.名字(` 且接收者的**声明类型**必须是本类/本接口（大写类名当接收者的静态/工具类调用 `OrderConverter.toDifferenceResp(…)` 也算本类）（`ideContractNames` 把实现类与其接口都算作 owner，所以实现方法也能找到持有接口的调用方），Java 文件限定；实现方按 `implements 接口` 找类，再在类里找该方法的声明。分节标题都带「（文本匹配）」，不冒充语义结果；三条查询全部失败时提示 `lspFailed`，不再谎报「没有已知调用点」
  - **同文件的裸调用也算**（`advance(id)` 这种）：私有方法只有本文件能调，别处同名裸调用是本类自己的方法；重载靠**实参个数 vs 形参个数**区分（`ideParenIndex` / `ideArityAt`），读不准就保留。语义查询偶尔回空（项目模型未就绪）时，这条兜底能直接把调用方补出来
  - **`ideTextualIsDeclaration` 的类型段不能含 `\s`**：`[\w$<>\[\],.?\s]+\s+名字\(` 会把缩进 + 裸调用（`        advance(`）当成「类型 + 名字(`」，于是每个调用行都被判成声明、被调用方列表整行丢弃（踩过：⌘+单击 报「没有已知调用点」而调用链里明明有 5 个调用方）。类型必须是**用空格隔开的非空 token**，并排除 `return` / `new` / `throw` 这类语句前缀
- **未装 LSP 的引导页**：进入代码工作区时打 `/dsh-ide/doctor`，`ctx.lsp` 没挂载就弹「代码导航未就绪」。**先让用户选主语言，再给对应的引导，不要默认 Java**（不是所有人都写 Java）：语言用**下拉框**（自绘 `.iw-setup-select` + `.iw-setup-menu`，`position: fixed` 定在触发器下方、下面放不下就往上弹；**不要用原生 `<select>`**，理由同字体菜单），选项是 Java + `IDE_LSP_SERVERS` 里的 9 种语言 + 其他语言，**默认不选中**（显示「请选择语言」）；选 Java 走 `docs/guides/navigation.md`（`dsh-lsp-java`、链接 npm 包页），选其他语言走 `ideLspGuide(entry,'install')`（专属引导或 `lsp-install.md` 模板）并显示该服务器与安装命令，选「其他语言」只说明支持范围与设置入口。引导只有**两步**：①点按钮复制引导（按钮就在第 1 步下面）②完全退出 DSH 再开即可（用户不用验证）。**不要再加「第 2 步：说明装的是什么」**——安装细节复制出去的引导里全都有，没有账号/许可证配置就没必要单列一步（用户反馈）；要说明服务器，只在步骤下面放一行 `.iw-setup-note`（`这个引导会安装 pyright（MIT），不需要账号或授权。`，Java 用 `setupServerNoteJava` + npm 包链接）。下拉框一直显示，改选即换引导，不需要额外的「换一个语言」；语言多了也只是菜单变长，不会把卡片撑开。`setupBody` 文案不能写死 Java（`test/harness.mjs` 断言），语言选择在 `40-panel.js` 的 `IdeSetupDialog` 里用 `IDE_LSP_SERVERS` 生成。
  - **管道包版本不一致时直接一键更新**：弹窗检测到「已装了管道包，但版本与当前 DSH 不一致」（`lspPipeline.stale`）时，主操作是「一键更新管道包」，调用应用级路由 `/dsh-ide/lsp-pipeline-update` 的 `update`，由宿主用启动器的 `profileContext.packageManager`（没有就用 `dsh-runtimes` 自带 Node + pnpm.cjs，再退回 PATH 的 pnpm）在 profile 里执行 `pnpm add --save-exact <已装包>@<当前 DSH 版本>`；装完回读版本，仍不对报 `lsp-pipeline-update-stale`，失败带 `command` 在按钮下面显示命令块 + 「复制命令」。这种状态**不再默认展开语言选择和复制安装引导**（`ideLspPipelineUpdatable`，原引导收在「还是需要安装语言服务？复制安装引导」链接里）；必需包都对齐、但 LSP 还没挂载时只提示完全退出重开（`ideLspPipelineAligned`），也不展示引导。一个管道包都没装时也走「选主语言」流程，下面可以一键安装或复制安装引导。
  - **语言服务一键安装（含管道包）**：`/dsh-ide/lsp-install` 接收 `{language}`（只接受宿主白名单 `LSP_SETUP_CATALOG` 的 10 个 id）；先复用管道包安装逻辑补齐必需包，再装服务器（npm 类装到 `~/.local/lib/dsh-lsp`，Go 类走 `go install`，C/C++ 只探测已有 clangd），最后用 `configEditor.insert/edit` 写 `lsp` / `lsp-stdio` 行与 `servers.<lang>`（不覆盖其它语言或已有同名 server）。成功回 `{pipeline, servers, restartRequired}`；失败返回 `lsp-install-*` / `lsp-config-*` 错误与可复制 `command`，**每个安装入口都有「一键安装」和「手动安装」两个按钮**（正常只显示这两个按钮；点「手动安装」展开该语言的复制安装引导，安装失败时自动展开，引导仍可复制给 AI）。`/dsh-ide/doctor` 的 `lspPipeline` 带 `servers`（读 `dsh-lsp-stdio` 的配置），弹窗据此区分「管道包已对齐但没有语言服务」与「需要重启」；已对齐且没有语言服务时不会用重启提示堵死安装入口。设置页每行有「一键安装」「手动安装」，安装失败自动展开安装引导；npm 类服务（Java/PHP/Kotlin/TypeScript/Python/Shell/JSON-HTML-CSS）都接入一键更新（白名单扩到 7 个包，TypeScript 同时更新 `typescript@6`），自动更新提示仍只检查 Java/PHP/Kotlin 三个。Windows 兼容：npm 走 `npm.cmd` + shell，Go 若解析到 `go.cmd` 也走 shell 并逐项加引号，自带运行时用 `node.exe` + `pnpm.cjs`，路径全部由 `join` 生成；重启提示同时说明 macOS ⌘Q 与 Windows 托盘退出。
  - **引导内联进 bundle**（`build.mjs` 把 `docs/guides/*.md` 读成 `const IDE_GUIDES = {…}`）：曾经由宿主路由 `/dsh-ide/guide` 按请求读文件，但宿主模块要重启 DSH 才重新加载——用户刷新页面拿到带按钮的新客户端、宿主还是旧的，点下去就是 404，而失败提示又在对话框背后的横幅上，表现成「点了没反应」（用户实测）。现在没有网络也没有版本耦合，`ideGuideText('navigation')` 直接取全文。
  - **结果就地显示**：复制成败写在按钮下面（`setupGuideCopied` / `setupGuideFailed`，`.iw-setup-status`），**不要**只靠 `store.setNotice`——消息在对话框遮罩后面，用户看不见。
  - 引导文件随包发布（`package.json` 的 `files` 里，中英各一份），`test/guide.mjs` 校验中文原文、`test/i18n.mjs` 校验英文原文与占位符一致、bundle 里两种语言都在。`dsh-lsp-java` 不需要授权，插件只引导、不登录也不下载服务器
- **语言服务（设置 →「代码工作区」→「语言服务」）**：列 10 个服务器——Java（单独一行，带版本与更新）、Kotlin、PHP、TypeScript/JS、Python、Go、C/C++、Shell、SQL、JSON/HTML/CSS；每行显示服务器名、许可、启动命令、扩展名与状态，右侧「一键安装 / 安装引导 / 卸载」：一键安装直接装包并写配置，失败时保留并展开**给 AI 的引导**（来自 `docs/guides/lsp-install.md` / `lsp-remove.md`，或 PHP 自己的引导；构建时内联进 `IDE_GUIDES`，运行时用条目的 `yaml`/`install`/`remove` 替换 `{{…}}` 占位符），可复制、也可直接选中全文。
  - 状态有两个来源：**学来的**（查询成功记 `ok`「已连接」，宿主回 `LSP_UNAVAILABLE`（`no LSP provider handles`）记 `missing`「未配置」）+ **点「检测」学来的**（`/dsh-ide/lsp-detect` 只查 PATH 上命令在不在，**绝不执行命令**——探测查询会把服务器拉起来建索引）。优先级：`ok` > 命令不在（`absent`「未安装」）> `missing`「未配置」> 命令在（`installed`「已安装」）> 「未检测」。进这一页会自动检测一次（**静默**，不闪按钮），每行也能单测；**进行中的行按 id 记**（`detect.pending[id]`），不要用一个全局 `busy`——那会让整列按钮一起变「检测中…」再变回来，用户以为「点一行查了全部」（实测反馈）。装了的话把解析到的路径挂在状态标签的 `title` 上。**不要**为了让状态变绿去发探测查询。
  - 点到没有服务器的语言（目录里有）时：双击 / ⌘+单击失败会弹 `IdeLspPromptDialog`（`40-panel.js` 渲染，`state.lspPrompt`），里面是安装引导 + 「设置 → 代码工作区 → 语言服务」的指路；目录外的语言维持原来的「未找到定义」。
  - **区分两种失败**：`LSP_UNAVAILABLE`（大写，seam 在、但没有 provider 接这个扩展名）才弹安装引导；`lsp-unavailable`（小写，seam 根本没挂载）走「代码导航未就绪」引导页，不要混。
  - 引导的复制前缀用 `lspGuidePrefix`，**不要复用** `setupGuidePrefix`（那是 Java 引导页的措辞）。
  - **Java 服务器在列表第一行**：这个区在设置左栏的叫「语言服务」，右侧带一个数量小标（N = Java + 目录里的服务器，当前 10）；右栏里 `dsh-lsp-java` 和别的服务器在同一个 `iw-lsp-list` 里，显示已装版本与「检查更新 / 更新」。打开设置时查一次 status；「更新」调 `/dsh-ide/lsp-update` 的 `update`（只动 `dsh-lsp-java`，包名写死在宿主），成功后就地显示「已更新，重启 DSH 生效」并刷新状态。**不要**在插件加载时自动装服务器——语言服务器进程不会热替换，装完必须重启，静默安装只会制造「装好了没生效」的困惑。
  - **自动更新提示**：重启后第一次进入代码工作区时（`enter()`，页面生命周期内一次）静默查 `/dsh-ide/lsp-update` 的 `status`；`updateAvailable === true` 就把 `{installed, latest}` 放进 `state.lspUpdateNotice`，由挂在 `shell.overlay` 的 `IdeLspUpdateToast` 在窗口右上角提示（不自动消失，可点关闭；卡片底部有「更新 / 忽略」：更新直接调 `/dsh-ide/lsp-update` 的 `update`，期间按钮禁用并显示「更新中…」，成功后显示已更新到哪个版本，失败则显示错误；忽略与右上角 × 共用同一个 `store.setLspUpdateNotice(null)` 处理）。点主区域（或「打开语言服务设置」）直接打开 设置 → 代码工作区 → 语言服务：DSH 的 `openSettings` 只注入给已被账号菜单占用的单例槽，所以优先通过 `ctx.shortcuts.registry.invoke('settings.open', …)`（DSH 菜单同款通道，Web/Desktop 都可用；桌面端 native keyboard 会拦下合成的 DOM keydown），旧版才退回按当前生效的绑定合成 keydown；打开后点本插件的 settings 分区和语言服务 tab。自动检查只查版本，**绝不自动安装**。文案键是 `lspUpdateToast*`。提示根节点带 `data-dsh-theme`（=`state.theme` 的合法 id），字体族/字号用 `--iw-font-mono` / `--iw-font-size`（跟设置里的代码字体、字号同步），宽度压到 min(350px, 视口-24px) 的紧凑卡片。离开代码工作区的 `enter()` 清理函数执行 `store.setLspUpdateNotice(null)`，所以切回对话/切去别的面板时提示一起消失。
  - **权限守卫**：`/dsh-ide/lsp-update` 的 `status`（检查更新）只读，任何会话都能调；只有 `update` 走 `routeChangesWorkspace`。会话不在宿主内存里（还没物化 / 刚切换）时，`sessionScopeOf` 从 `ctx.sessionQuery.observeSession()` 的 `permissions` 投影 + `permissionPresets.resolve(currentValue).sandbox` 读真实权限，读不到才按只读兜底——**不要**把「没物化」直接判成只读，否则完全权限的会话也会报 `read-only-session`（用户实测）。
  - 条目数据都在 `57-lsp-servers.js` 的 `IDE_LSP_SERVERS`：加语言 = 加一条（`langs` 用 `ideLangOf` 的语言 id），`yaml` 里 `<node>` / `<prefix>` 是占位符，运行时换成字典里的 `lspPlaceholderNode` / `lspPlaceholderPrefix`（「<node 绝对路径>」「<npm 全局包目录>」）；说明与 clangd 的系统安装步骤在 `noteKey` / `installKey` / `removeKey` 指向的字典里。
- **Code Vision**：可见**方法**声明行尾显示「N 个用法 · M 个实现」+ 最后提交人（`dev · 2026/11/3`）；只认类体层级（缩进 ≤4）的声明；计数用 2 次 LSP 查询、作者用 1 次 `git blame`，都按文件版本缓存，滚动不重查；LSP 不可用时只显示作者，失败的查询不写缓存（不会显示假的 0）

- **引用格式**：`com.x.Y` / `com.x.Y#member`（`ideCodeReferenceOf`，只对 `src/main|test/java|kotlin|…` 下的源码有效，其他文件退回 `@路径#L行 名字`）；**同名方法（重载）要带全限定参数类型**（`ideSymbolReferenceOf` 读文件后判断：`#generate(java.lang.String, java.lang.Long)`，`java.lang.*` 与 import 进来的类型都补全，泛型参数也补），没有重载时保持短格式；符号菜单、文件树、⌘⇧C 都走它。
- **符号右键菜单**：复制名称 / 复制引用 / 复制引用回对话。引用 = `@相对路径` + `#L{n} 名字`（来自 span 的 `data-iw-line`/`data-iw-sym`）；只给路径是信息缺失。chip 要保持是 chip，行号另打字补上；jar 标签页只有「复制名称」
- **左边栏的归属（面板家族约定，两个全局标记）**：
  - **默认收起侧边栏**：偏好 `sidebarDefaultCollapsed`（默认 `true`）。关掉后 `enter()` 不调用 `hideSidebar()`，面板工具栏的手动开关仍走 `toggleSidebarManually()`；设置页「侧边栏」里切换时，若当前工作区仍挂载，由 `applySidebarDefaultFromSettings()` 立即生效。
  - `globalThis.__DSH_ACTIVE_PANEL__`：面板挂载时写自己的 id，卸载时**延后一拍**再看——被别的面板改掉说明换到了兄弟面板，导航栏继续收着；还是自己的 id 才是回对话。
  - `globalThis.__DSH_PANEL_SIDEBAR_FOLDED__`：**这一轮是不是面板家族把栏收起的**。谁收谁置 true；离开家族时由最后走的一方还原并清掉。
  - 为什么要有台账：收起可能是兄弟面板（数据窗口）做的，再切回对话时收起的那个实例早没了，「我收的我负责还原」的实例标志会丢归属——用户实测 ⌘3→⌘1、⌘2→⌘3→⌘1 栏都不回来。还原前还要看 `ideSidebarCollapsed()`：用户自己又展开了就别再把它收回去。
  - 改这段逻辑时数据窗口的 `50-panel.js` 要一起改；`test/harness.mjs` 用真实列状态锁着（进入收起、离开还原、兄弟接手不还原且台账保留、手动展开后离开不回卷）
- **两条快捷键**：`⌘⇧C` 复制引用回对话、`⌘⌥T` 在数据窗口打开表，都作用在当前标签页
  - 复制引用的尾部 `#L<行> <符号>` 来自 `state.lastSymbol`——每一次符号手势（双击/⌘+单击/⌥+单击）和符号右键都会写它，所以快捷键与右键菜单产出**同一条引用**；符号属于别的文件时只给文件路径，不瞎带行号（`ideReferenceSuffix` 是纯函数，有用例）
  - 打开表走 `ideDataWindowOpenEntity`，与文件树菜单同一个实现：`@TableName` 解析、数据窗口未安装/无表名等提示都一致；jar 源码标签页给「依赖源码不是工作区文件」的提示
- **收起后的球写「对话」**（`floatBallLabel`，英文 Chat）：那是这个插件的对话入口，不要再写死 `AI`（用户反馈）。球上仍保留「有审批在等」的告警点。
- **收起后的球悬停展开主题色弧**：鼠标停在「对话」缩略球上时，球变成白底 `×`，四颗 30px 圆钮从球心沿左上弧线弹开（`iw-float-radial` / `iw-float-dock-tile`）；颜色只用当前主题的品牌色（不写死多种色值），实心那颗是 Git，其余三颗是带品牌色微光的「暂无窗口」空位。spring 曲线 + 48ms 错峰，关闭时反向收回。点击 Git 钮是**开关**：已打开就关闭 Git 窗口，已关闭就切回代码工作区并打开；`title`/`aria-label` 随状态在「打开 Git 窗口 / 关闭 Git 窗口」间切换。中心 `×` 只收弧，不展开助手卡。
- **复制引用回对话**：**只有悬浮卡真正展开时**才插进卡片草稿（`floatCollapsed === false`）；收起成小球或不可见时一律回对话、把引用追加到**当前对话框**的草稿末尾（已有文本/附件不动，插的是真芯片）：输入框是 Lexical，`@` 从菜单选候选才变芯片，所以按人打字顺序逐段输入（Tab 进目录、末段回车），每步核对候选；对不上就退化成纯文本 `@相对路径`，绝不选错文件

### 4.1.1 弹窗拖动

`src/client/15-drag.js`：**所有浮层对话都能拖标题栏挪位置**（Usage 弹层、调用链、差异/历史/分支选择器、Search Everywhere、LSP 安装引导弹窗）。

- 抓手是标题栏：`.iw-pop-head`（弹层）、`.iw-palette-handle`（Search Everywhere 顶部 8px 的条）、`.iw-setup-title`（引导弹窗标题）；
- 全局只在 `IdePanel` 挂载时绑一次 `pointerdown`（捕获阶段），拖动用 `transform` 叠加、不改布局；`WeakMap` 记每个浮层的偏移，浮层卸载即回收，重开回到原位；
- 位置夹在视口内（四周 8px），拖不丢；拖动开始 `preventDefault`，不会选中文本，也不会顺手把弹层当成「点空白」关掉；
- **按钮、输入框、文本域、下拉、链接、列表行都不算抓手**（`ideDragTarget` 里排除），所以输入、关闭、点结果照常；
- 新增一个弹层 = 给它一个 `.iw-pop-head` 样式（或把类名加进 `IDE_DRAG_HANDLES`），别的不用改。菜单（`.iw-menu`）是瞬态的，**不要**做成可拖动。

### 4.1.2 字体设置（设置 → 代码工作区 → 字体）

- 设置左栏点「字体」进来，控件直接铺开（两列布局之后没有「设置 ▾」折叠）；右栏窄，字体预览落在控件下面。
- 点开后有**字体选择**：自绘菜单列 14 个常见等宽字体（JetBrains Mono、Fira Code、Source Code Pro、Hack、Cascadia Code、Consolas、Menlo、Monaco、SF Mono、DejaVu Sans Mono、Ubuntu Mono、Lucida Console、Andale Mono、Courier New，对齐 IDEA 字体页常见选择）+ **系统默认等宽** + **自定义…**（输入任意字体名）。选择存 `codeFontFamily`。
- **不要用原生 `<select>`**：用户实测在 DSH 里点它弹不出列表（原生弹出层在嵌在 Electron/对话框里时会被吞掉）。现用自绘菜单：触发按钮 `.iw-settings-select`（按钮 + 三角形）、列表 `.iw-font-menu`（`position: fixed` 在按钮下方、不透明 `bg-layer-1`、`z-index: 140`）、选项 `.iw-font-option`；菜单必须渲染在**所有控件之后**（否则后面「代码字号/行高」行会盖在它上面），点空白 / Esc / 滚动 / 缩放都关闭。
- **字体是否装了要查出来**：`ideFontInstalled(family)` 用 canvas 量 `mmmmmmmmmmlli` 的宽度、和一个不存在的哨兵字族比较（**不要用 `document.fonts.check`**——未安装的系统字体它也返回 true）。
- **没装的字体按需下载**：`IDE_FONT_FAMILIES` 每项是 `{ name, url }`；开源字体带 jsDelivr 的 fontsource woff2（JetBrains Mono / Fira Code / Source Code Pro / Cascadia Code / IBM Plex Mono / DejaVu Sans Mono / Ubuntu Mono），`ideLoadWebFont` 用 `FontFace` 下载并注册（失败自动试 `fastly.jsdelivr.net` 镜像），成功前不动当前字体。菜单里这些标「（可下载）」，点击即下载；下载失败给橙色提示并保持原选择。
- **没有下载源的字体只在系统里装了才出现**（Consolas / Menlo / Monaco / SF Mono / Lucida Console / Andale Mono / Courier New）：`visibleFamilies = 已安装 ∪ 有 url`。用户明确要求「找不到下载源的就别展示」，避免出现选了没反应的条目。
- **菜单里滚轮不能把菜单关掉**：`.iw-font-menu` 自己可滚动（14 个字体超过 260px），关闭监听挂在 window 的捕获阶段——以前任何 `scroll` 都会 `close()`，在列表里一滚菜单就「闪退」（用户实测）。现在 `onScroll` 先看 `event.target.closest('.iw-font-menu')`，列表内部滚动不动菜单，外部滚动才收起。
- **刷新/更新后要自动补装选过的字体**：`FontFace` 注册只活在当前页面，页面重载后选过的 JetBrains Mono 会退回系统等宽，用户得重新点一次才会下载（用户实测「每次更新插件都要重新下载字体」）。`apply()` 里按保存的 `codeFontFamily` 调一次 `ideEnsureWebFont`（失败静默、HTTP 缓存兜底），测试锁在 harness 的字体块。
- 字号/行高/文件树字号三行照旧：**代码字号**（10–24px，0.5 步进）、**行高**（倍数 1.0–3.0，0.1 步进，默认 1.6）、**文件树字号**（10–24px）；每行都有「恢复默认」，值存在 `localStorage` 的偏好里（`codeFontSize` / `codeLineHeight` / `treeFontSize`）。`.iw-gesture-chip { white-space: nowrap }`，否则「恢复默认」在窄列里折成两行。
- 展开区右侧是**实时预览**：样例代码用编辑器同款字族、字号与行高（`IdeFontPreview`），改任一值立刻反映；颜色取当前主题的语法色，不另造颜色。
- 行高存的是**倍数**，像素值由 `ideCodeLineHeightPx(字号, 倍数)` 算（夹回 1–3、四舍五入到像素），`40-panel` 把它写成 `--iw-code-line-height`；预览用同一个函数，所以两边永远一致。
- 字族由 `ideFontStack(名字)` 拼成 `"名字", ui-monospace, …`（空 = 纯系统等宽栈；名字里的引号/分号/反斜杠会被清掉，避免破坏 CSS），`40-panel` 写成 `--iw-font-mono`；**设置弹窗不在 `.iw-root` 内**，预览必须自己 inline 带上 `fontFamily`，不能只靠变量。
- **字体相关的 CSS 全部在 `src/client/font.css`**：代码区字族/字号/行高、文件树字号、预览样式。`build.mjs` 把它内联成 `IDE_FONT_CSS`，`00-css.js` 用 `${IDE_FONT_CSS}` 拼进样式表——**不要**再把 `font-family`/`font-size`/`line-height` 写回 `00-css.js`，以后加字体只改 `font.css`。
- 改字号/行高的入口：`store.setCodeFontSize`、`store.setCodeLineHeight`、`store.setTreeFontSize`；`test/harness.mjs` 有 `ideCodeLineHeightPx` 的边界用例，`test/guide.mjs` 断言 bundle 里真的带上了 `font.css` 的内容。

### 4.1.3 设置页两列布局

设置 →「代码工作区」是**两列**（版面参考 dsh-im）：左列是分区标题，右列只画当前分区的内容。

- 左列分区：快捷键 / 字体 / 依赖与源码 / 语言服务（带数量小标）/ 悬浮助手卡；点标题切换，选中项用 DSH 自己的导航色（`--dsw-specific-sidebar-nav-item-active`，浅色主题是 `#ebeef2`）。
- **不要用 `--dsw-alias-bg-layer-*` 做选中态**：浅色主题里这三个 token 全是 `#fff`，选中了看不出来（实测）。
- 右栏不再套折叠：以前每块是一行「设置 ▾ / 查看 N」，两列之后点左栏就是展开，右栏直接铺开；`IdeLspServersGroup` 也因此只剩「提示 + 列表」，没有自己的标题行。
- 右栏比整页窄（约 400px）：字体预览在右栏里改成一列（`.iw-settings-pane .iw-font-settings`），语言服务行的 `.iw-lsp-meta` 最小宽度收到 96px，免得按钮被挤到下一行。
- **右上角是版本块**（`IdeVersionBadge`）：常驻 `v当前版本`；进设置页查一次 `/dsh-ide/plugin-update` 的 status——比最新旧就显示「有新版本 x.y.z」（绿色），否则「已是最新」；按钮「更新版本」点下去再查一次，**一致就显示「已更新到最新版本」**（不重复安装），不一致才真装并显示「已更新到 x.y.z，重启 DSH 生效」。更新结果（`note`）和错误（`error`）分开存：刷新状态只清错误，不能把刚做完的更新结果擦掉（踩过：错误写在 `setError` 后立刻 `check()`，成功分支把错误清空，用户点了没反应）。`link:` 安装显示「当前是本地链接安装，请更新源码仓库」。
- 结构在 `src/client/59-gesture-settings.js` 的 `IdeWorkspaceSettingsSection`：`panes` 数组（`{id,label,count?,body}`）+ `pane` state，样式在 `00-css.js` 的 `.iw-settings-split / .iw-settings-nav / .iw-settings-pane`。新增一块设置 = 往 `panes` 加一条，不要再往页面里平铺一行。

### 4.3 搜索
- **Windows 上搜索必须能用**：`resolveRipgrep` 按「Electron 解包目录（`resources/app.asar.unpacked/dsh|/node_modules`）→ asar 目录 → 单文件运行时旁挂 `<exe>-rg(.exe)` → Windows 专用目录（`%APPDATA%\npm\node_modules`、`%LOCALAPPDATA%\Programs\DeepSeek Harness\resources`、`%ProgramFiles%\DeepSeek Harness\resources`）→ 在这些根下 `findRipgrepUnder` 有界遍历（深度 ≤8、≤20000 个目录项，找到即缓存）→ PATH 里的 `rg`」顺序找二进制并缓存；**找不到或起不来时不再报 503，而是走 `grepFallback`**（Node 自己扫工作区：跳过 `.git/node_modules/target/build/out/dist/.idea` 等，≤4000 文件、单文件 ≤1 MB、命中上限同 rg，实测 1900 文件的仓库 111ms）。rg 输出的路径统一 `platform.toPosix` 并去掉 `./`/`.\`（Windows 反斜杠曾让结果对不上），`relativize` 对相对路径也回 POSIX。搜索失败时弹窗空态显示错误码（`paletteSearchFailed`），不再只写「没有匹配项」。
- **粘贴引用直接定位**：搜索框接受 `com.x.Y#member` / `com.x.Y#member(java.lang.String, java.lang.Long)` —— `idePaletteFileQueries` 把包名换成路径查询、`#` 后面拆出成员名和参数，`ideMemberLine` 读文件按声明挑重载（参数个数 + 简单类型名匹配），结果行带上成员行号，回车/点击直接跳到那个方法（类结果会显示 `com.x.Y#member`）；没带签名时落到第一个声明。
- **Search Everywhere 的「API」分类**：查 Spring 接口端点——先用 rg 找含 `@GetMapping/@PostMapping/@PutMapping/@DeleteMapping/@PatchMapping/@RequestMapping` 的 Java 文件，再逐文件解析（`ideApiEndpointsOf`：类上的 `@RequestMapping` 当前缀，方法注解的路径可数组、可换行、可用相对路径，`@RequestMapping` 读 `method = RequestMethod.X`），路径与方法名都参与匹配；结果行是 `POST /web/v1/after-sale/page`，副标题 `Controller#方法`，回车跳到**方法声明行**（`ideApiRank` 让路径完全相等的排最前）。`所有` 视图里 API 排在「类」之后。**Feign 客户端也算端点**：`@FeignClient(path = "…")` 的 `path` 并进前缀（`name`/`value` 是服务名，不是路径），与类级 `@RequestMapping` 叠加；这类行副标题带 `· Feign`，方便区分「提供方」和「调用方」。
- **Search Everywhere 的分类名**：`符号` 这一页改叫「方法」（tab 文案 `paletteTab_symbol`），行内标签按实际类型显示 类 / 方法 / 字段 / API（`entry.symbolKind`）；分类顺序：所有 / 类 / API / 方法 / 文件 / 文本 / 操作。
- **Search Everywhere**：双击 Shift / 工具栏放大镜 / 快捷键打开，七分类（所有 / 类 / API / 方法 / 文件 / 文本 / 操作），**默认「所有」**——`类` = 文件即类（`ideFqnOf` 出全限定名）；`符号` = 声明形状的 ripgrep 前缀搜索（`ideSymbolPattern`：类/接口/枚举/record、字段、方法、常量、`function/const/def`），**是文本启发式不是符号索引**，局部变量可能混入；`所有` = 类 → 符号 → 文件（非源码）→ 文本（**含源码文件**，仅去掉与符号行完全相同的行）→ 操作；**结果按匹配度排序**（符号 `ideSymbolRank`、文件 `ideFileRank`、文本 `ideMatchRank`、命令 `ideActionRank`）
- 样式用 DSH 菜单 token；文件树筛选框没有被任何快捷键占用（**不要**再加 `⌘P`：窗口级派发器在文件树没挂载时也会吃掉它，表现为「按了没反应」），只能点输入框

### 4.3.1 文件内查找

`⌘F` / `Ctrl+F` 在代码视图右上角浮出查找条（`.iw-find-bar`，绝对定位，不占代码行）：

- 输入即搜；`.*` 正则、`Aa` 区分大小写、`W` 整词三个开关；右侧 `1/N` 命中计数（无结果是「无结果」，正则写错是「正则无效」+ 输入框红边）
- 回车下一个、Shift+回车上一个、`↑`/`↓` 按钮同样；命中环绕（末尾回到第一个）；当前命中自动 `scrollIntoView({block:'center'})`
- Esc 关闭并清空查询
- 命中用**深色底**：`.iw-find-hit`（半透明品牌色压黑），`.current` 更重并带一圈描边；底图用 `color-mix` 派生，不给 10 套主题各加变量
- **命中不破坏语法色**：`ideFindSegments(runs, hits)` 只按命中边界切段、`cls` 保持原样，命中信息另放 `find` 字段；`ideSymbolOfRun` 仍能认出标识符，⌘+单击/双击照常
- 纯函数都在 `10-core.js`：`ideFindMatcher`（编译查询，非正则时转义元字符，零宽匹配手动推进防止死循环）、`ideFindScan`（逐行扫、给整份文件编号）、`ideFindSegments`（切段）；`test/harness.mjs` 有 8 条用例
- 快捷键走登记处 `find-in-file`，由 `IdeCodeView` 自己派发（改键即时生效），不看面板是否可见
- **右键也能查找**：源码上右键（有选中文本时）或符号上右键，菜单里都有「在文件中查找」，查询取当前选中文本 / 符号名；菜单用 `store.setFindRequest({ query })` 通知代码视图，代码视图读到就打开查找条并清空请求（一次性）。选中文本在 `contextmenu` 那一刻读出来随菜单带上——菜单打开后再读选区已经没了
- **Esc 一定能关**：查找条开着时在 window 上挂一个**捕获阶段**的 keydown 监听；焦点跑到 ↑/↓ 按钮上时输入框自己的 keydown 收不到 Esc（踩过）
- **hooks 必须全部在提前 return 之前**：`IdeCodeView` 在「空文件 / 加载中」时会 `return` 一个占位，之后再加 `useMemo` 就会让加载态与就绪态的 hook 数量不一致，React 抛 #310，**整个面板崩掉、表现为「进不去代码工作区」**（这次就踩了）。`test/harness.mjs` 有两条源码顺序断言锁住这件事；加新 hook 一律放在 `const lines` 那一带

### 4.4.1 与数据窗口联动

`src/client/73-data-bridge.js` 是数据窗口（`dsh-data-window`）事件桥的**调用方**，契约在对方仓库的 `docs/BRIDGE.md`：

- 数据窗口激活时设置 `window.__DSH_DATA_WINDOW_BRIDGE__ = { v: 1 }`；本插件只在标记存在时显示菜单项；
- 请求 `dsh-data-window:request`（`environments` / `openTable` / `openSql`），回执 `dsh-data-window:response`，按 `id` 匹配，2s 超时（`environments` 8s）；
- **跳转前先问环境**：`openTable`/`openSql` 之前先发 `environments`——0 套照旧不带，1 套直接用它的 `env`，多套弹 `IdeDataWindowEnvPicker`（`.iw-overlay` + `.iw-pick-row`，`state.envPicker`）让用户点；取消就整次中止、什么都不做。选中的 `env` 随请求带上，数据窗口只在该环境里找表/挑库，找不到回 `env-not-found`（IDE 提示「这个环境里没有这张表」）
- 文件树右键 Java/Kotlin 文件 → 解析 `@TableName` 发 `openTable`；编辑器符号右键 → Mapper 方法发 `openSql`（`@Select` 等注解优先，其次按 namespace 在 XML 里找 statement，动态 SQL 会带注释提示原文粘贴；数据窗口粘进编辑器前会按它自己的 `dwFormatSql` 格式化一次，`-- defaults:` 这类头部注释原样保留）；
- MyBatis 动态 SQL 会先转成可执行 SQL：`<foreach>` 展开 3 条默认值、`#{}`/`${}` 按方法签名里的参数类型填默认值（数字 `1`、字符串 `'demo'`、日期时间），SQL 头部注释列出默认参数；XML 的 `<if>/<where>/<set>/<trim>/<choose>` 会展开成静态 SQL。仍不自动执行，用户在数据窗口里改值后自己跑。
- **`<include refid="..."/>` 会展开再拼**（`test/data-bridge.mjs` 有用例）：同文件 `<sql id>`、跨命名空间的片段、嵌套 include、include 自带的 `<property>` 都解析；解析不到的 refid 在 SQL 里留 `/* include not found: x */` 并在头部注释列出，条件被吃光后剩下的空 `WHERE` 直接去掉——绝不给数据窗口一段 `WHERE` 后面直接 `ORDER BY` 的语法错误 SQL。
- **标签属性里的 `>` 不算标签结束**（踩过，用户截图：SQL 中间多出一行 `0">`）：`<if test="billStatusList != null and billStatusList.size() > 0">` 这种写法遍地都是，用 `[^>]*>` 匹配开标签会在属性质里的 `>` 处截断，剩下的 ` 0">` 被当成 SQL。所以所有开标签（if/when/otherwise/where/set/trim/foreach/include 的 property/bind/sql/select/兜底清理）一律用引号感知的 `IDE_DATA_WINDOW_TAG_ATTRS`（`(?:"[^"]*"|'[^']*'|[^>"'])*`）拼正则，别再手写 `[^>]*>`
- 本插件只解析、不执行 SQL；定位库、只读校验都在数据窗口与它的 Host 里。

### 4.4 与对话联动
- 用 DSH 自带的「已编辑 N 个文件」卡片即可：**点文件行**直接进本插件工作区（见 4.1 的拦截项）；插件不再渲染自己的改动卡片（原 `turnTail` 卡片已删除，`58-turn.js` 随之移除）

### 4.4.2 悬浮助手卡（豆包式）

`src/client/74-float.js`：浮在代码工作区上的小聊天卡，**进代码工作区自动出现、回对话自动消失**；**可拖动**（表头按下拖，位置存 `floatX/floatY`，渲染时按视口夹取，永不出屏）。

- 挂 `shell.overlay`；可见性跟 **`selectPanel()`**
- **可拖可缩**：表头拖、四边/右下角缩放（最小 280×220），手势挂 window
- **终端面孔**：表头终端按钮在「对话 / 终端」间切换。**优先复用 DSH 自己的终端视图**：`lib/client.terminal.js` 是 sidebar-terminal 的 lazy chunk（xterm + `TerminalBody`，509 KB），页面只有在打开过终端标签后才加载它；`ideFloatTerminalChunk()` 先 `require('@deepseek-ai/dsh-client-ui-sidebar-terminal/client.terminal.js')`，未注册时按 client-modules 的 `chunkUrl` 规则（`__DSH_BOOT__.entries` 的 `url` 去掉 `/??` 段）插 `<script>` 让它自己注册，然后 require 拿 `{ TerminalBody }`。渲染时伪造它需要的 slot props（`useTabInfo` 返回固定 occurrence、`useTerminal`/`useTheme` 包 `view.state` 与 theme observable、`t` 取 `locale.bind('sidebarTerminal')`），容器必须 `flex:1; min-height:0; height:100%; overflow:hidden`，否则 xterm 按内容撑到 3000px 溢出卡片（踩过）。
  - 每个会话一个悬浮终端（key/contentId `dsh-ide-window:float-terminal`），切走不杀进程；`missingTerminal`（Host 重启后旧终端没了）自动 `attempt+1` 换新 contentId 重建，不要显示侧边栏那句「请新建终端」。
  - chunk 不可用时退回纯文本终端（`IdeFloatPlainTerminal` + `ideTerminalFold`：剥 ANSI、按光标位置覆盖、`\r` 回行首、`\x1b[K` 擦行尾、清屏）。**纯文本分支每帧都要 `view.acknowledge(revision)`**，漏了流会在 snapshot 之后停住（踩过）。
- **`ideFloatRow` 拿不到组件的 props**：它是模块级函数（`function ideFloatRow(row, tr, io)`），只能从 `io` 里取东西。需要 `openInWorkspace` 时必须先从 `io` 解构、并在调用点（`visibleEntries.map` 里）传进去。**直接引用会抛 ReferenceError**，而那一行在**渲染时**执行，于是每条消息都被兜底的 catch 换成 `String(row.text)`——整段 markdown 显示成原文（用户实测：`##`、表格、反引号全部原样出现）。`test/harness.mjs` 有两条断言锁住这个形状。
- **markdown 里的引用链接**：目标允许被尖括号包住（`[名字](</Applications/DeepSeek Harness.app/…/README.md>)`，CommonMark 的写法，DSH 自己产出的引用就是这样）。**正则里那个字面的 `\(` 不能丢**——`\]` 之后必须紧跟 `\(` 匹配真实左括号，再是非捕获组 `(?:<…>|[^)\s]+)`，最后 `\)`；写成 `\](?:…)` 会静默失配，整条链接退化成一段原始 markdown 文本（踩过，调试花了很久）。图片的写法同步支持。
- **点引用链接先看类型**：`ideFloatOpensInWorkspace(path)` 判「本机绝对路径 + 扩展名不是二进制」（图片/压缩包/音视频/字体/可执行都在 `IDE_FLOAT_BINARY_EXT` 里）→ 先试 `store.openAt()`（工作区内，会切面板并定位）/ 传进来的 `openFile`，**失败再退 `store.openExternal()`**（工作区外的文件用绝对路径开一个只读标签），**真的开出来了才 `preventDefault`**。**不要指望 `<a target=_blank>`**：Electron 桌面端常直接拦掉新窗口，看起来就是「点了没反应」（用户实测：点插件 README 的引用完全没动静）。网页链接（`http(s)` / `mailto`）和图片这类二进制才留给浏览器。`IdeFloatMarkdown` 因此收两个可选 prop：`store` 与 `openFile`，行内解析通过第四个参数 `options` 往下传。
- **`openExternal` 是工作区外文件的唯一入口**：`tab.path` 直接存绝对路径，`ideAbs()` 认得以 `/` 或 `C:/` 开头的一律原样返回（**不要再给它拼工作区根**，否则变成 `/ws/Applications/…`）。内容照样走 `files.read`（DSH 的 files 服务按绝对路径读，不限制在工作区内，实测能读 `.app/Contents/Resources/app.asar` 里的文件），文件树里不出现它、`revealInTree` 跳过、VCS 色带为空。`openAt` 的契约不变（只认工作区内），既有用例锁着这条，别为了外部文件去放宽它。
- `.iw-float *` 一律 `border-box`
- **字号固定 14px（DSH 正文）**，字体继承宿主；只有配色跟工作区（`data-dsh-theme`）
- **跟随面板的会话**：消息进 `state.sessionId`；模型 chip 走 `modelDirectories.directoryFor(id).store` 的 `select()`，权限 chip 发 `/permission <preset>`、显示值读投影 `projections.get('permissions').currentValue`
<!-- 改动列表：卡片已移除（插件拿不到 turn 的 deliverables，宿主摘要只在内存里且晚于回复；用户要求不要这个框） -->
- **问答也进卡片**：`ask_user_question` 是 `tool/call`，答案在配对的 `tool/result`（文本 `{"answers":[{id,selected[]}]}`）里
  - **已回答** → 右对齐蓝气泡：header 12.5px 三级色、问题 14px 二级色、选中项 14px 一级色（上边距 4px）
  - **未回答** → 整张卡（和对话里那张同一套度量）：eyebrow 11px 三级色、标题 16px、选项行 12px 圆角 + 序号徽标 20×20（radius 4，`bg-layer-3`）+ 14px 标签 + 13px 说明；卡片本身 `bg-layer-1` + `0 0 0 0.5px border-l1` 细环 + 两层软阴影（对话那张卡没有边框）；底部一行提示 + 「去对话作答」
  - **作答只能在对话里**：宿主 `ctx.remote.userQuestions.answer` 对前台问题返回 `false`（作答权由 DSH 自己的卡片持有），所以卡片的按钮走 `goToChat()` 切回对话，不假装能在这里答
- **审批（`approval/asked`）也进卡片**：`role: 'approval'` 自成一卡（eyebrow「等待审批 / 审批结果」+ 工具名 + reason + 底部一行），compact 模式下**永不被隐藏**（和未作答的问题卡同一规则），`approval/decided` 按 `id` 回填到同一张卡（`allowed-once / rejected / cancelled / unavailable` → 已允许这一次 / 已拒绝 / 已取消 / 没有可用的审批人）。发生时先 `flushBatch()`，免得那张卡跑到正在等批的命令上面。
  - **为什么不在卡里做「允许/拒绝」**：DSH 的审批请求是 `approval/request` **waterfall** 远程事件，唯一的作答者是 `dsh-client-ui-approval` 插件——它把审批卡挂在对话的输入区，返回的 promise 就是决定本身。插件再注册一个监听器要么抢先消费（对话那张卡消失，卡片一收起审批就彻底没人能答），要么根本轮不到，所以卡片只展示 + 「去对话处理」（`goToChat()`）。别改成「假装有按钮」或「自己 register 一个 handler」。
  - 收起成球时球上点一个告警点（`iw-float-ball-dot`，`ideFloatPendingApprovals(rows) > 0`），tooltip 是「有审批在等，点开处理」。
- **图片点开预览**：点缩略图开卡内全屏层（`Esc` 关、`复制图片` 走 canvas→PNG）
- **能选中**：卡片与 `.iw-md` 要列进 `html.iw-select-code` 的白名单
- **中文输入法组词时按 Enter 只上屏、不发送**：keydown 里先看 `composingRef`（`compositionstart/end` 维护）、`event.isComposing`、`keyCode === 229`，再看 `compositionend` 之后 80ms 内的那次 Enter（部分输入法先发 end 再发 keydown）；三条任一命中就交给输入法。**只判断 `isComposing` 不够**——踩过，用户组词按 Enter 直接把半句话发了出去
- **进度按对话的样子进卡片**：`tool/call` 在 transcript 里**成批**变成一行步骤（`ideFloatStepKind` 把工具映射成 commands/read/write/search/web/questions/plan/tools，`ideFloatStepTitle` 复刻对话的措辞：一条=`执行了命令`、两条=`执行了命令并搜索代码`、三条以上=逗号连接+`等`，共用前缀「已」要去重）。**只有真正渲染的行（有文字/图片的消息、问题卡、交付卡）才切断批次**，别用空 assistant 消息切——那会把一次批量拆成一行一条；同一 `callId` 出现两次要按 id 去重。最后一批 `open`，`running` 时显示 `正在运行命令 · <细节>`（bash 取 `arguments.description`，没有才用 `command`）。底部计时行固定 `深度求索中，用时 X ···`，**起点取最近一条用户消息的 `time`**（不要用「发现 running 的时刻」，会重置成十几秒）。图标：步骤用 `IdeTerminalIcon`（`>_`）、计时行用 `IdeSparkleIcon`，字号 14px 与正文一致（早先 13px + 蓝点，和对话差得远）。被测：`ideFloatStepKind`/`ideFloatStepTitle`/批次切分都有用例
- **事件流里的东西不再"静默丢弃"**（`74-float.js` 的 `ideFloatTranscript` / `ideFloatNotice`）：卡片对 `binding.eventSource` 的每条事件都有交代——
  - `assistant/message` 的 `reasoning` 块 → **思考**行（折叠，预览首行）；`user/message` 且 `source.kind !== 'user'` → **上下文注入**行（`agent-instructions` / `time-context` / `runtime-context` / `skill-catalog` / `compact-checkpoint` / `tool-jobs` / `user-approval`，用 `IDE_FLOAT_CONTEXT_LABELS` 出中文名）
  - `tool/call` 的 `arguments`（原始 JSON，能解析就缩进）与 `tool/result` 的文本 / `isError` / `reason` 挂在批次行上，展开能看到 `▸ 工具名` + 参数 + `↳ 输出`
  - 其余事件一律成 **notice 行**：审批（`approval/asked|decided|policy`）、后台作业（`job/registered|settled`）、压缩（`compaction/start|summary|end|prune`）、重试（`llm/retry`）、失败尝试（`assistant/attempt`）、待办（`todo/write`）、模型/权限/沙箱切换、`workspace/changes`、`system/message`、`request/context`、`session/title*`、`developer/message`（工具增删），**未知类型兜底成 `floatEvent` + 原始 JSON**（真实会话里发现过 `request/context`/`session/title*` 这些插件事件）
  - **只吞纯簿记**（`IDE_FLOAT_SILENT_EVENTS`）：`turn/start`、`step/start`、`step/end`、`request/header`、`session/end-seed`、`llm/retry-started`、`agent/inbox/spliced`、`session-log-deepseek/delivery-accepted`——一次长会话里这些有 1.4 万条，且没有任何可读内容；`turn/end` 只在**非 completed** 时成行（回合成败要看得见）
  - **默认是「本轮状态板」，不是阅读器**：`ideFloatVisibleRows(rows, running, detail)` 在 `detail !== true` 时只留 **最后一条你说的消息 + 它之后的每一条输出**（一轮里 agent 会在工具调用之间说好几段话，对话里逐条显示，卡片也逐条显示）+ 待回答的问题卡 + 最新文件卡；`思考`、`上下文注入`、`工具批次`、notice 全部不进正文（细节去对话看）。踩过两次：①一口气把事件都摊出来，用户看到的是一屏行，反而看不清"现在在做什么"；②反过来只留最新一条输出，一轮里前面那些「改完了，再补个用例」全被吞掉（用户实测反馈）。
  - **省略号只属于状态行，回答必须完整**（踩过：一度把助手输出压成一行，用户直接指出来「输出到对话的内容不要省略，省略的是『正在调用工具』这个框」）。所以：
    - 助手回答照对话的排版**整段渲染**（`IdeFloatMarkdown`，段落/代码块/表格都在），绝不 clamp
    - 用户消息用 `iw-float-pre`（`white-space: pre-wrap` + `-webkit-line-clamp: 4`）：**保留你打的换行**（markdown 会把单个换行折成空格），超 4 行才截
    - 只有左下角那行状态（`iw-float-live` 的 `.iw-float-step-text`）是 `nowrap` + 省略号，一行到底
    - 紧凑模式只决定**显示哪几行**，不负责截断文字
  - **完整记录在设置里**：`floatEvents` 这一项现在叫 **「显示详细过程」**（默认关），打开即回到全量行模式（`detail === true`）：思考、上下文注入、工具参数与输出、系统事件（审批/作业/压缩/重试/标题/权限/沙箱/请求上下文/系统提示词/未知类型）全列出来
  - 所有行默认折叠（`IdeFloatFold`，自身 `useState`，靠 row.key 保状态），展开显示详情；详情按 `IDE_FLOAT_DETAIL_MAX`（6000 字）截断；首屏渲染 `IDE_FLOAT_MESSAGES` = **200** 行（原来 6 行会把历史截没）；能往上翻到多少行由设置里的**行数上限**决定（`floatRowLimit`，默认 **2000**，范围 200–20000）
  - 运行中：当前批次是左下角钉住的实时状态（见上一条），因此**不在正文重复**（`ideFloatVisibleRows(rows, running)`），跑完的批次回到正文
  - **流式增量（transient）永远不成行**：`entries` 里 `type: 'transient'` 的 `assistant/live-chunk` 是"正在写的这条消息"的分片，一条 chunk 一行会刷成几十行 `事件 {attemptId…}`（踩过，用户截图直接糊了一屏）。transcript 第一件事就是跳过它们，落定的 `assistant/message` 才是正文
  - **左下角那行只显示"最新一条活动"**（`ideFloatLiveActivity(rows, rawEntries.current)`，注意要喂**原始 entries**——`entries` 状态已经是折好的行，拿它判断永远是空）：
    - **流式正文直接进正文，不出「正在输出」状态行**（用户对照 DSH 指出的：对话是边生成边打印，没有这个步骤）。`ideFloatStreamRow(liveStream)` 把 `text-delta` 累积成一条 `role: 'assistant'` 的 `.iw-float-streaming` 行接在正文末尾，按 Markdown 渲染；落定的 `assistant/message` 一到，transient 消失、这条行也随之消失，不会重复
    - 流式**思考**仍然出一行 `思考中 · <尾部>`（紧凑模式不展示思考内容，没有这行就什么也看不见）
    - 否则看**最新一批工具是否还在等结果**（批次行的 `pending`：`tool/call` 有、对应 `tool/result` 还没有）→ `正在运行命令 · <细节>`
    - 都没有 → **不显示**（旧批次不能挂到下一轮，踩过：新回合一直显示上一轮的「正在运行命令」）
    - **不能按「最新一条事件是 tool/call」来判断**：真实顺序是 `tool/call` → `job/registered` → `job/settled` → `tool/result`，执行期间最新事件往往不是 tool/call，按事件类型判断会导致整段执行期没有状态行（踩过，实测 `last: job/registered` 时长时间空白）
    - 尾部取最后 220 字再折成一行预览（`ideFloatPreview`），始终只有这一行，不随历史增长
    - **空档期显示「正在分析请求」**（`ideFloatLiveActivity(...) ?? { kind: 'analyze' }`）：DSH 对话里 `message.stepProcess.thinking` 就是这句，模型还没吐第一个字时卡片原来只剩计时行、看着像卡住。现在只要 `running` 且既没流式分片、也没有在飞的工具，就显示「正在分析请求」，阶段之间不再有空白
    - **`analyze` / `tool` 这两种状态没有 `text`**：尾部预览统一走 `ideFloatLiveTail(live)`，它先按 kind 返回空串再读 `live.text`（踩过：直接在组件里 `live.text.slice(-220)`，analyze 一出现就抛 `Cannot read properties of undefined (reading 'slice')`，整个 `shell.overlay` 槽位崩掉、连悬浮球都没了）
    - **没有可读参数时要带上工具名**（`ideFloatLiveText` 的 `suffix = detail || 工具名`）：`browser_evaluate` / `todo_write` 这类参数里没有 `description`/`command` 的工具，以前只显示「正在使用工具」，用户看不出在干嘛；现在显示「正在使用工具 · browser_evaluate」，和对话里那行一致。有可读参数时仍以参数为准（`正在运行命令 · sleep 20`）
- **排队消息也进卡片**（`ideFloatQueueRows` + 卡片底部 `renderQueue()`）：数据源与对话里那块「N 条排队消息」**完全一致**——`binding.session.projections` 的 `inbox` 投影 `next-turn`（`source.kind === 'user'` 才要），再补 `session.getSnapshot().pendingSubmissions` 里 `placement === 'queued'` 的回显（Host 还没收编时不能闪没，按 `rpcId` 去重）。
  - **附件（图片/文件）也要进队列行**（踩过：只取了 `type === 'text'` 的块，排队里的图片直接消失，连纯图片消息整行都没了）：`ideFloatQueueAttachments` 从 inbox 的 `content` 块取 `{type:'image'|'file', attachment}`，`ideFloatPendingAttachments` 从回显的 `attachments` 取（图片还带 `value.previewUrl`，可直接显示，不用再读）。**文本为空但有附件也要成行**
  - 缩略图 26×26 圆角、点击进卡内大图；Host 收编后的图片没有 URL，走和消息图片同一个 `readAttachment` 路径（`queueImageKey` 作依赖的 effect 填 `pictures` 缓存），文件名用 12px chip + 省略号抬头是 `N 条排队消息` + 收起箭头，**一条时不出抬头**（直接显示带队列图标的那一行），与 DSH 的 dock 同规则；每条可编辑（Enter 保存 / Esc 取消）、删除、插话发送（`session.updateQueue(id, {kind})`，`kind` 为 `edit`/`remove`/`steer`，运行中才可 `steer`）。投影用 `faceOf('inbox').subscribe`，拿不到就退到 `subscribeAny`
- **`/` 与 `@` 和对话一样分节、同一个数据源**：onChange 里用 `ideFloatTrigger` 取光标所在的 token（行首或空白后、到光标、无空格）。
  - `/` 三节：**添加**（文件→转 `@`、目标、计划、反馈）、**指令**（压缩、权限、模型→打开模型菜单、下载日志，外加 Host 里其他指令）、**技能**（`ctx.remote.skills.list({ sessionId })`——**这里要传对象**，传字符串拿不到）。前四项是编辑器动作，其余走 `binding.session.command('/name')`；名称/说明用本插件 locale（`floatCmdGoal`/`floatCmdGoalDesc`…），因为 Host 那份目录只有英文 name/description
  - `@` 两节：**文件与文件夹**（`workspaceFiles.list(sessionId, dir)`，`'.'` 是根、其余相对路径、条目只有 `{name,type}`）+ **对话**（按标题过滤其他会话，选中即切换悬浮卡的会话）
  - ↑/↓ 选、Enter/Tab 选中、Esc 关，目录**下钻**成 `@dir/`、文件变引用 chip、技能插入 `/<名字> `。菜单绝对定位在输入框上方（`.iw-float-input` 必须是 `position: relative`）
- **浮层挂在触发器上**：会话列表从标题 ▾ 向下、权限与模型从各自 chip 向上。菜单曾是卡片的 flex 子节点，于是点模型菜单会跑到卡片顶部——现在 `useLayoutEffect` 按触发器与卡片的 rect 算出 `left/top` 或 `right/bottom`，再用内联样式粘上去（卡片可缩放，写死偏移会漂）。`useLayoutEffect` 要记得在 `build.mjs` 的解构里导出
- **会话模式（Agent 预设）也显示在输入区底行**：`mode` chip 放在权限 pill 与思考/模型 chip 之间，只展示不切换（切换仍在 DSH 里做）。值读 `session.projections` 的 `agentPreset` 投影（字符串；`projections.get` / `faceOf().getSnapshot()` / 会话快照三条兜底），订阅 `faceOf('agentPreset').subscribe` 跟着变；名字优先用预设自己的 `name`（自定义模式），内置预设（`standard/ptc/minimal/cordis`）借 DSH 自己的 `settings.agentPreset` 命名空间文案（`ctx.locale.bind('settings.agentPreset')` 的 `preset*Name`），拿不到再用本插件 `floatMode*` 兜底，最后才显示 id。预设列表来自 `ctx.remote.agentPresets.list()` 的 `value.presets`
- **输入区 = DSH 的 composer**：一个 16px 圆角容器（内边距 `10px 10px 8px 14px`），里面是无边框 textarea（占位文案同 DSH）与底行 `＋（圆形）/ 权限 pill（锁+文字+⌄）/ 空隙 / 思考等级 / 模型 chip / 圆形发送键（↑，运行中变 ■）`；引用是蓝色 chip，粘贴图片走剪贴板 `image/*`（≤4 张、单张 8 MB），发送 `prompt([image…, {text: refs + 正文}])`
- **跟随当前会话（`floatFollow`，默认开，持久化）**：`ideFloatTargetSession(state)` 决定卡片展示哪个会话——跟随用 `state.sessionId`；关掉后用卡片自己的 `state.floatSessionId`（只本次进程有效），DSH 里怎么切都不动。卡片标题菜单里点会话：跟随时照旧 `openSession()`，不跟随时只 `store.setFloatSessionId()`（不动面板）；不跟随时菜单顶部有「不跟随当前会话 · 在下面手动切换」提示。卡片里点「＋ 新建会话」用 `pinnedAdoptRef` 收养新会话，避免不跟随时新建完还停在旧会话。重新打开跟随会清掉钉子
- **表头**：`▾` 标题 **居中、16px、最多 20 个字**（超出加省略号，悬停给完整标题 + 工作区路径），标题颜色按**卡片里这个会话所属的工作区**取色（`ideFloatTitleHue` → `--iw-float-hue` → `ideFloatWorkspaceHue`，再和正文主色 `color-mix` 混，浅色/深色都压得住对比度）。**不要用面板当前的 `state.rootPath`**：卡片钉住会话后（`floatFollow` 关），切面板工作区时会话没换，颜色却会跟着变，等于没有意义（用户实测反馈）。会话行会从列表里消失（列表只列当前工作区的会话），所以还要 `ideFloatSessionWorkspace` 从工作区账本（`workspaceSnapshot.items` 的 `path`/`sessionIds`）兜底；没标题时兜底显示的工作区名也走这条路径；右侧 `＋` 与 `–`/`×` 放在绝对定位的 `.iw-float-head-right` 里，标题才会在整条表头里真正居中
- **滚到顶 = 翻历史**：正文滚到顶部时（`scrollTop <= 4`）调用 `binding.session.loadOlder()` 补一页（DSH 的会话窗口是分页的：首屏 ≥50 条消息、最多 500 条），同时打开 `historyMode`——**否则补进来的旧行会被「只画本轮」过滤掉，看起来像没加载**。historyMode 下 `ideFloatVisibleRows(..., history)` 铺开整个已加载窗口的对话（`step`/`reasoning`/`context`/`notice` 仍然不画）。补完把 `scrollTop` 推到「长出来的高度」，视线不跳；`rowLimit` 每次 +200（上限 2000）让补进来的行真的出现。发消息或切会话回到「本轮状态板」；没有更多历史时滚到顶只展开已加载的历史，不再请求
- **到顶继续上滑 = 加载更早（回弹手势）**：正文滚到顶后继续往上滚（滚轮 `deltaY < 0` / 触摸下拉），内容被「拉」下来一段（`pull` 像素，最多 `IDE_FLOAT_PULL_MAX`），到 `IDE_FLOAT_PULL_TRIGGER`（64px）自动调 `loadOlderRows({ reveal: true })`，补完把视图移到新加载那段的开头；不用点任何按钮（用户明确要求「不想再点一次」）
  - **不要再挂「滚到顶就加载」**：到顶立刻翻页的话，回弹一下子都看不到；`onScroll` 只管贴底状态
  - **监听器用回调 ref 挂，不要用 effect**：`createOlderGesture(node, api)` 在 `ref={attachBody}` 里创建——节点一出现就挂、卸载就解绑。用 `useEffect` + 依赖数组时，收起成球期间 `bodyRef` 是空的，展开口很容易错过重挂，手势就整个失效（踩过：浏览器实测拉不出任何反应）。依赖里也**不能写 `collapsed`**（它在组件后面才声明，会抛 `Cannot access 'collapsed' before initialization`，整个 `shell.overlay` 槽直接崩掉、卡片整个不见）
  - **回弹行是 flex 子项**：正文是 `flex-direction: column`，只写 `height` 会被 `flex-shrink` 压成 padding 高度（实测拉不动），必须同时写 `flex: 0 0 <h>px` + `minHeight`
  - **高度不加 transition**：每个 wheel 事件都会重启过渡，看着像卡住；跟着滚轮实时变
- **补历史期间不许贴底**：贴底 effect 在 `olderRef.current.busy || pending` 时直接 return，`loadOlderRows` 先把 `stickRef.current = false`——否则补完立刻被拽回底部，看着像「没加载」
- **程序化滚动要防自触发**：`reveal` 把 `scrollTop` 设为 0 会再发一次 scroll 事件；`suppressUntil` 未过期时不重复加载
- **表头按钮**：`＋` 新建、`–` 收起、`×` 关闭（模型与思考等级在输入区，别重复）
- **每次打开 DSH 都从「收起来」开始**：卡片存在，但只占一个 44px 圆球（`floatCollapsed` 初值 `true`，不持久化）；球**由 CSS 钉在窗口右下角**（`right/bottom: 20px`，`left/top: auto`），窗口放大缩小都在原位——早先用卡片坐标算，最大化后还停在旧尺寸的位置，看着像跑到屏幕中间
- **窗口尺寸变化要重渲染**：`resize` 监听里 `setViewportTick` 一次，否则卡片坐标还是旧视口的夹取结果
- **`⇧`+空格**（`Shift+Space`，`dsh-ide-window.float-toggle`，可改键）：不可见→展开、球→展开、展开→收球；设置里关掉悬浮框时给一条提示而不是假装切了
- **收起/关闭/开关**：`–` 收球、`×` 关闭（`floatClosed`，只本次进程内有效，重启才恢复）、设置页开关 `floatEnabled`（默认开，持久化）；渲染处统一 `open = floatOpen && enabled && !closed`
- **可脱离工作区（`floatDetached`，默认关）**：`selectPanel()` 不再按面板开合（`panelId === IDE_PANEL_ID || detached`），`enter()` 清理也跳过。脱离时卡片按 **DSH 自己的外观**（不挂 `data-dsh-theme`、字号继承），贴回工作区才用工作区主题与字号
- **归档不列**：按 `WorkspaceSnapshot.archivedSessionIds` 过滤
- **引用优先给悬浮卡**：`referenceToChat` 命中上面 `open` 就把 `@引用` 走 `store.setFloatInsert` 追加进卡片草稿并聚焦（不跳转），否则回对话插芯片
- **切换/新建会话**：两级菜单——先列工作区（按 `WorkspaceSnapshot.items` 的 `sessionIds` 归属分组，当前工作区置顶并默认展开，未归属会话进「未分组」，与侧边栏一致），点工作区头展开它的会话、再点收起（单开）；会话标题只取 `title`（空显示「未命名」，不再回退目录名），blank（DSH 可复用的新会话占位）、已归档、子代理不上列表；工作区组头 12.5px/600、会话 13.5px，组头颜色与表头标题同源（`ideFloatWorkspaceHue(path)` 的色相，再与正文主色 `color-mix`，所以当前工作区的标题和组头颜色完全一致，不同工作区不同色）。切换 = `openSession` + `enterProject` + 140ms 重选面板；新建 = `startSession()`（只能按 sessionId 变化判定）
- **终止**：`session.getSnapshot().running` 为真时，发送键变「停止」→ `session.cancel()`
- **默认大小 744×560**（宽度 = DSH 对话列宽）；设置页 ±20 步进调宽/高（280–1200 px），写 `dsh-ide-window:v1` 的 `floatWidth/floatHeight`；拖动只改当前值
- **对话按 DSH 的样子排版**：**没有「你 / 助手」标签**；用户消息右对齐、`max-width: min(477px, 82%)`、气泡 `--dsw-specific-bubble` + 20px 圆角 + `10px 16px` + 14px/22px，下方右对齐 `HH:MM`（13px，取事件 `time`）+ 复制按钮；助手整宽左对齐、无气泡、14px/24px（段落/标题/列表节奏同对话：段落 16px 首尾归零）
- **正文按对话排版渲染**（`IdeFloatMarkdown`），代码块、表格、行内代码都照抄对话的度量：代码块 16px 圆角/42px 表头/11px·19px SF Mono/自动换行；表格只留行分隔线，13px/22px，单元格 `10px 16px 10px 0`；**行内代码**取对话那条规则（`display:inline-flex` + `0 5px` + `--dsw-radius-sm` + `0.875em` + `0.5px solid --dsw-alias-border-l1` + `--dsw-alias-markdown-inline-code` 底色），表格内同样 `0.875em`
- `IdeStyles` 渲染成卡片的**兄弟节点**（否则样式文本会进正文）

### 4.5 设置（设置 → 左侧导航「代码工作区」）

- **它是设置左侧导航里的独立一页**（`settings.section`，id `dsh-ide-window`，order 70，排在「归档管理」这一层），不再塞进「通用设置」里当一行——那样既挤又得先点「查看」才能看到内容。导航标签来自 `locale` 的 `settingsNav`（代码工作区 / Code workspace），由 `label: () => translate('settingsNav')` 提供
- **快捷键**（9 条，全部可改，点「修改」直接按新键；「恢复默认」逐条重置）；手势三条是下拉（双击 / ⌘+单击 / Ctrl+单击（仅 macOS）/ ⌥+单击，互斥）
- **分组**：`快捷键` → `基础设置`（字号、Maven 本地仓库）→ `悬浮助手卡`（启用、跟随当前会话、脱离代码工作区、显示详细过程、行数上限、默认大小）。悬浮卡相关单独成组，别塞回「基础设置」
- **基础设置 → 字号**：代码字号（默认 12.5）、文件树字号（默认 14.5），10–24px 步进 0.5，行高按比例联动
- **悬浮助手卡**：启用开关（行标签叫「启用」，组头已经叫「悬浮助手卡」，别重复）、**跟随当前会话**（`floatFollow`，默认开、持久化；关掉后 DSH 里切会话不带动卡片，只能在卡片标题菜单里手动切；关掉那一刻把当前会话钉住）、脱离代码工作区开关、显示详细过程、**行数上限**（`floatRowLimit`，数字输入，默认 2000、范围 200–20000，越界夹回并在输入框里改回真实值；它决定卡片最多画多少行——超过就只说「卡片只保留最近 N 行，更早的请看会话框」，`floatStartCapped`）、默认大小（744×560）±20 步进
- **Maven 本地仓库**：留空=自动检测，下面一行直接显示当前在用的路径
- 整页样式走 `.iw-settings-section`（max-width 720px、上下留白），`IdeStyles` 由组件自己渲染（设置弹窗不在 `.iw-root` 里）

### 4.6 快捷键（唯一登记处 `IDE_SHORTCUTS`）

| id | 类型 | 默认 |
|---|---|---|
| `dsh-ide-window.toggle` | key | 桌面 `⌘2` / Web `⌥⌘I` |
| `dsh-ide-window.back-to-chat` | key | 桌面 `⌘1` / Web `⌥⌘U` |
| `dsh-ide-window.float-toggle` | key | `Shift+Space`——显示/收起悬浮框 |
| `dsh-ide-window.git-window` | key | `Alt+1`（`⌥1`）——打开/关闭底部 Git 窗口；悬浮球弧线里第 1 个窗口 |
| `dsh-ide-window.terminal` | key | `Alt+2`（`⌥2`）——打开/收起悬浮卡的终端；悬浮球弧线里第 2 颗圆钮 |
| `code-workspace.search-everywhere` | sequence | 双击 `Shift`（窗口 400ms） |
| `code-workspace.find-in-file` | key | `⌘F`（Windows `Ctrl+F`）——当前文件内查找 |
| `code-workspace.copy-reference-to-chat` | key | 桌面 `⌘⇧C`；Web `⌘⌥C`（`Ctrl+Shift+C` 是浏览器审查元素） |
| `code-workspace.open-table` | key | `⌘⌥T`（Windows `Ctrl+Alt+T`） |
| `code-workspace.gesture-definition` | gesture | 双击 / ⌘+单击 / Ctrl+单击（仅 macOS）/ ⌥+单击 |
| `code-workspace.gesture-usages` | gesture | 同上（互斥） |
| `code-workspace.gesture-chain` | gesture | ⌥+单击（三个动作互斥） |

**加一条新快捷键**：只在 `05-shortcut-registry.js` 加一条，设置页自动出现；`key`/`sequence` 由 `90-apply.js` 的派发器处理。

**按钮悬停提示**：凡是对应快捷键的按钮 / 菜单项，props 一律用 `ideShortcutTipAttributes(label, action, state, tr)` 生成（同时得到 `title` 与 `data-iw-tip`；`05-shortcut-registry.js` 的 `ideShortcutLabel` 按当前 `shortcutBindings`、平台和运行时算，文案模板是字典里的 `shortcutTip`），不要写死 `⌘2` 或 `双击 Shift`。`90-apply.js` 的 `IdeQuickTip` 常驻 `shell.overlay`：`pointerover` 到带 `data-iw-tip` 的控件时立即画 `iw-quicktip` 气泡，并临时摘掉 `title`（否则浏览器约 500ms 后还会再弹一次），离开 / 点击 / 滚动 / 按键时还原；工具栏 `IdeToolButton` 与标签页「对话」也自己带上了 `data-iw-tip`。已接：对话表头入口、侧栏底部入口、标签页「对话」、工具栏搜索、文件树 / 源码右键里的查找 / 复制引用 / 打开表、Search Everywhere 的返回操作、悬浮球与悬浮卡（收起 / Git / 终端）、Git 窗口关闭按钮。改键后提示会即时更新；`test/harness.mjs` 锁住默认值、Web 默认值、序列、改键、提示位置和这些调用点。

---

## 五、关键设计决策（为什么这么做）

1. **中栏面板占 `main`，不把主面板搬进右侧栏**。
   右侧栏方案试过两次都失败：面板被卸载、蒙版盖住输入框。**不要再试把主面板或它的 `main` 槽位搬过去**。
   右侧栏只允许一个**独立的页面标签**（`dsh-ide-window:workspace`，见 4.1.7）用于会话文件入口：它共享 store/代码页组件，但不 `selectPanel`、不隐藏左导航、不碰悬浮卡；别再把它和「把主面板放右侧栏」混为一谈。
2. **不注册进 DSH 快捷键目录**。
   那条目录就是官方「编辑快捷键」弹窗的内容，注册进去必然和 DSH 命令混在一起；用户要求「独立分类 + 可改键」，所以绑定由插件自己存（`prefs.shortcutBindings`），派发用 capture 阶段监听器。
   `ctx.shortcuts` 只用来读平台/运行时、以及 `describeBinding` 判冲突。
3. **`⌘W` 不绑**。它是 DSH 的「关闭窗口」，菜单里不写快捷键提示，避免误导。
4. **jar 源码只读**：不反编译、不复制、不落盘；进程内只缓存 `类名 → jar 路径`。
6. **状态放 store、结果缓存到模块级**。切到代码工作区会卸载对话组件，`useState` 会丢；`ideTurnStates` / `ideSummaryRequests` 是为此存在的。
7. **设置项内联展开，不弹窗**。`shell.overlay` 的层级低于设置弹窗，弹窗会被盖住。
8. **引用靠输入框自己的 `@` 流程落地，不伪造草稿**。DSH 没有给插件的「写入对话草稿」API：`conversation.input` 的 shell 是插件内部实例，客户端 Service 目录里也没有 composer 服务；直接写 `localStorage` 的草稿只有新建会话时才会被读取。所以「复制引用回对话」是先把面板切回对话，再在输入框里按人打字的顺序输入 mention 让 DSH 自己生成芯片——这是唯一能拿到真芯片、又不动已有草稿的路子。

---

## 六、怎么开发与验证

```bash
cd ~/dev/dsh-ide-window

# 改完源码后必须构建（client.js 要一起提交，别人安装时不会跑构建）
node build.mjs && node --check client.js

# 全量测试（平台 / 诊断日志 / 状态 / VM 夹具 / 归属推断 / 真实 ~/.m2 jar）
npm test

# 本体完整性（签名 + app.asar 哈希基线 + 可疑新文件）
./check-dsh-untouched.sh

# 平台兼容（每个功能都要过，清单见 3.2）
node test/platform.mjs
```

Windows 开发者把上面三条换成 `.ps1` 版本：`.\check-dsh-untouched.ps1`、`.\start-test-instance.ps1`。

### 浏览器自测（用户明确要求「每次改一个功能就自己去测」）

```bash
# 起一个独立实例（用 web profile，不污染桌面端）
cd <某个仓库> && dsh --profile web --port 0 --no-open
# 日志里会打印 http://127.0.0.1:PORT/?token=...
```

- 用浏览器自动化（bsk 工具）打开该 URL 操作；`evaluate` 可以派发 `contextmenu` 等合成事件
- 用 `./start-test-instance.sh` 起独立实例：固定端口 57999、家目录 `/tmp/dsh-ide-test`、自动把本机 **`~/.dsh/.credentials.yaml`**（真实账号/API Key，`llm-deepseek` 只是附件缓存不是凭据）复制进去，所以打开就是已登录（左下角有头像），不会再弹「开始使用」；「预览版说明」只在全新家目录出现一次，点「继续」后写进该家目录的存储，重启不再弹。带 token 的 URL 追加在 `/tmp/dsh-ide-test/url.log`，随时 `grep` 取最新一条
- 宿主在启动时缓存客户端 bundle：**重建 client.js 后必须重启这个独立实例**，只刷新页面拿到的还是旧代码
- **改完客户端代码后**：桌面窗口必须 `⌘R` 刷新；只改宿主路由要**完全退出 DSH 再打开**
- 判断是否生效：设置里能不能看到新条目 / 控制台有没有 `client.js 404`

### 装/重装

```bash
dsh plugin --profile desktop add link:~/dev/dsh-ide-window
```

---

## 七、坑与教训（都踩过）

| 症状 | 根因 | 正确做法 |
|---|---|---|
| `cannot get property "shortcuts" without inject` | 插件导出没声明该服务 | `build.mjs` 里 `inject: ['slots','locale','shortcuts']` |
| 快捷键注册整条失败 | 声明了 `web:linux` 默认值（该 profile 只允许 Slash/Comma/Period） | **不要**声明 `web:linux` |
| `plugins/...client.js?jsrev=… 404` | 重建了 bundle，已开窗口拿的是旧 rev | 让用户 `⌘R` 或重启；批量 URL 里一个过期整批 404 |
| 客户端与宿主路径规则悄悄分叉 | 两份实现各自演化、没有测试 | harness 的采样对比（6 个样例）锁住 `toPosix`/`isAbsolutePath` |
| 插引用后出现「点了没反应」或拼出一半路径 | `@` 触发只在词首生效；菜单用 Escape 关闭后焦点已不在输入框 | 先用空格把 mention 与前面的文字分开；每次改插入位置前重新 `caretToEnd(editor)` 聚焦，并在关菜单后等一帧再补尾部字符 |
| 右键菜单被截断/被覆盖 | `.iw-root` 是 `overflow: hidden`，外壳还有 transform，`position: fixed` 菜单被限制在面板内 | 菜单定位统一走 `useMenuPlacement()`（四个菜单共用，别各写一套 `Math.min`） |
| 设了「Ctrl+单击」跳转，macOS 上点符号却弹右键菜单 | macOS 把 Ctrl+单击当**二级点击**（`contextmenu`，`button` 为 0），而符号菜单分支排在 Ctrl 手势判断之前；另外 Ctrl 默认没绑任何手势，未绑定时本来就该落到菜单 | Ctrl 手势判断要放在符号菜单**之前**，并用 `button === 0` 区分真正的右键（`button === 2` 仍出菜单）；默认手势是 双击/⌘/⌥，想用 Ctrl 必须去设置里指定 |
| 双击 `extends ServiceImpl` 里的类名，弹出「声明 (50)」一屏 Repository | `类型 名字` 的判定把 `extends ServiceImpl<…>` 当成了方法声明，于是走「跳实现」；类名的实现就是它的**所有子类** | 跳转前用 `ideTypePositionAt` 判类型位置（extends/implements/class/泛型/new），类型位置不走实现兜底；LSP 兜底本身也加了 `implementationFallback` 开关，只有方法声明才允许退到 `goToImplementation` |
| 点 Mapper 接口方法只提示「当前位置就是定义」 | MyBatis 的方法体不在 Java 里，LSP 只能回答「这就是声明」 | 声明点击时先按 `namespace` + `id` 去 mapper XML 找语句并跳过去；XML 里没有该 id 才保留原提示 |
| 调用链说「没有找到调用方（可能已是入口方法）」，但控制器里明明有调用 | LSP 只回了**声明**（接口签名 + 被走的实现签名，`ideContractReferences` 还会补一条接口签名），非空于是走完流程、全部被 `callerAt === 'declaration'` 丢掉，而文本兜底只在**语义结果为空**时才跑 | 语义结果非空但**一个子节点都没加上**时，必须再跑一次文本匹配兜底；`textual` 标记只在真正用到文本行时置位。首轮索引进（`ImportExecutionKt` / 索引目录还在长大）时 LSP 也会回空，两者叠加就是这个弹窗 |
| 右键菜单离鼠标很远，飘在面板上方 | 用「条目数 × 28」估高度，估小了就 `y - 估计高度`，真实菜单更高、被夹到面板底边后整体上移 | 高度必须挂载后实测：放不下时让菜单**底边贴在指针**（`top = y - height`），不要用估算值；`useLayoutEffect` 在首帧前算好并保持 `visibility: hidden` 直到定位完成 |
| 切到浅色主题后代码看不清（深色语法色仍在用） | 语法高亮是写死的深色配色，没有跟着主题走 | 语法色走 `--iw-syn-*` 变量，每套主题各给一组并按对比度校验（正文类 ≥4.5:1，注释 ≥3.5:1）；`test/theme.mjs` 断言每套主题都有这 8 个变量 |
| 编辑器里拖拽完全没反应（或选框永远是全屏） | ① `setPointerCapture` 对合成 pointerId 抛错，异常发生在设置拖动状态之前；② 预设了全屏选框，按下点永远"命中选框内部"，只能移动不能重画 | ① `setPointerCapture` 包 try/catch，且放在状态设置之后；② **不预设选框**，第一下按下-拖动就是画框；① 的检查同理适用于所有合成指针测试 |
| 想在悬浮框里直接答题 | 宿主 `remote.userQuestions.answer` 需要 `inject: ['remote.userQuestions']` 才拿得到，且对前台问题一律回 `false`（作答权在 DSH 自己的问答卡上，`publishContinuedQuestions` 只接管已延续的批次） | 悬浮框只渲染题目（读 `tool/call` 的 arguments），提交按钮引导回对话，不伪造作答 |
| 点「×」关掉悬浮框后，`Shift+Space` 再也叫不出来（也不提示） | 关闭写 `floatClosed`，只重置于重启；而 `toggleFloat` 的判断只看 `floatOpen`，于是每次都走「设为可见」但 `floatClosed` 仍是 true | `toggleFloat` 命中 `floatClosed` 时先 `setFloatClosed(false)` 再展开——快捷键就是用来叫回卡片的 |
| 卡片缩到最小后 `/` 菜单只剩一行；菜单还半透明，代码从底下透出来 | ① 菜单绝对定位在 `.iw-float-input` 里，卡片 `overflow: hidden` 把超出部分裁掉；② 底色用 `--dsw-specific-menu`，那是 `#fcfdfeb3`（DSH 靠背后模糊，卡片没有 backdrop-filter） | 菜单改成 `position: fixed` 并按输入框的 rect 算 `left/width/bottom/max-height`（fixed 不被祖先 overflow 裁），宽度至少 340 保证名称/说明不被挤；底色用不透明的 `--dsw-alias-bg-layer-1` 加细边框 |
| 设置里关掉悬浮框再打开，卡片再也出不来（快捷键也没用） | `74-float.js` 把 `useState`/`useEffect`（resize 重渲染）写在了 `if (!open) return null` **之后**：关掉时少跑两个 hook，再打开时多跑两个 → 「Rendered more hooks than during the previous render」，`shell.overlay` 把整张卡卸掉 | **所有 hook 必须在 `if (!open) return null` 之前**；`test/harness.mjs` 里有一条源码断言盯着早退之后不许出现 hook |
| 悬浮卡整张没了（重启后明显），控制台没报错 | 行渲染里把图片节点也起名 `pictures`，遮住了上层的 `pictures`（附件 id → URL），`pictures[id]` 读到 null → 含图片的消息一渲染就抛错，`shell.overlay` 插槽把整个浮层卸掉 | 行渲染抽成 `ideFloatRow`，变量不重名（图片节点叫 `pics`）；**每行 try/catch**，一行坏数据不连坐整张卡 |
| 两个插件（代码工作区 + git 窗口）配色不一致 | 各自注入 CSS、各自用 DSH token，主题是本插件私有的 | 把主题做成跨插件约定：`localStorage['dsh-theme']` + `dsh-theme` 事件 + `[data-dsh-theme]` 选择器；对方只读这三样。只在 `.iw-root` 上作用域的选择器无法共享，必须用通用属性 |
| 在 YAML/JSON/CSS 里 ⌘+单击，调用方弹层显示不相干的 Java 方法 | 文本兜底（访问器 `active` → `isActive(`、`类型 名字(` 的声明形状、`implements` 扫描、jar 查找）是照 Java 写的，却对所有语言都跑。实测 YAML 里的 `spring.profiles.active` 被推成 `isActive(`，跳到了 `AfterSaleService.java` | 兜底入口先过 `ideJavaFallbacksApply(tabPath)`（`65-lsp.js`）；非 Java 文件只保留语言服务的语义结果，定义与用法两条路都要过这道闸 |

---

## 八、已知限制 / 待办

1. **DSH 重启后历史轮次没有改动摘要**（Host 内存态，官方卡片同样消失）——这是 DSH 自身行为，插件不做补偿。
2. **「添加到智能体上下文」是降级实现**：复制 `@相对路径` 并提示粘贴；DSH 未开放插件的对话草稿插入 API。
3. **分享前待办**：包名/License/`engines.dsh` 约束都已完成（MIT、`dsh-ide-window`、锁 `0.2.2-rc.3`）。
4. **每次改 `src/` 都要重新构建并提交 `client.js`**，否则别人装上跑的是旧代码。主题的调色板不在 bundle 里（`themes/*.css`），改颜色不需要重建。
5. 插件需要 `webServer` 服务：在没有 web 服务的 profile 里会显示 `pending (waiting for service: webServer)`，属正常。

---

## 九、文件地图（找东西用）

```
index.js                      宿主：20 条路由 + jar ZIP 解析 + git 状态/差异/blame/kinds/分支操作 + 诊断日志
client.js                     构建产物（提交）
build.mjs                     拼接 + 注入校验（禁止未声明的 ide* 辅助函数）
cordis.patch.yml              profile 插入项
locale/zh.json, en.json       UI 文案（889 键）+ 插件展示信息
src/client/05-shortcut-registry.js   ★ 快捷键唯一登记处
src/client/07-log.js         客户端环形日志 + 诊断快照
src/client/10-core.js         store / 偏好 / 标签页 / 视图持久化
src/client/12-theme.js        配色主题：注册表 + <link> 切换 + 状态栏切换器
themes/*.css                  10 套调色板（5 深 5 浅），只覆盖 alias token
src/client/30-code.js         代码视图 + 跳转 + 右键菜单挂载
src/client/42-git.js          Git 分支按钮 + 五个对话框（提交/推送/更新/新建/合并）
src/client/59-gesture-settings.js  设置分区 + 标签页菜单组件
src/client/90-apply.js        全部注册 + 入口
platform/{contract,macos,windows,index}.js  平台层（macOS / Windows 的差异都在这里）
test/platform.mjs            平台层测试：两个实现满足同一契约
test/diagnostics.mjs         诊断日志：环形缓冲、JSONL 文件、客户端上报
test/harness.mjs             VM 夹具测试（含客户端平台层）
test/maven.mjs                真实 ~/.m2 jar 端到端
test/theme.mjs                主题：注册表/清单/文件一致、token 集合一致、读取器 400/404
docs/guides/navigation.md     代码导航安装引导（给 AI 读，随包发布）
docs/guides/install.md        插件安装/升级/恢复引导（给 AI 读，随包发布）
test/guide.mjs                引导：两份文件的关键步骤、白名单 400/404
check-dsh-untouched.sh        本体完整性自检（macOS/Linux，开发用）
start-test-instance.sh        起独立自测实例（固定端口 + 复用本机账号，不再弹登录框）
check-dsh-untouched.ps1       ↑ 两个脚本的 PowerShell 版本（Windows 开发用）
start-test-instance.ps1
README.md                     面向使用者的说明（功能/手势/安装）
CHANGELOG.md                  更新日志（每次发版追加一节，跟着 npm 包一起发）
```

---

## 十、跟用户协作时的偏好（重要）

- 每次回复**开头先说「你好，simon」**。
- 一次只做**一件明确的事**，做完给「改了什么 / 怎么验证的 / 还差什么」。
- **不要**自行提交、不要自行改无关模块。
- 用户会指出「这个 UI 很突兀」「按道理应该有…」——这类反馈意味着要**对齐既有设计语言**或**补齐预期行为**，不要辩解。
- 交付前自查：`npm test` 全绿 + `./check-dsh-untouched.sh` 通过 + UI 截图/实测，缺一项就不算完成。
