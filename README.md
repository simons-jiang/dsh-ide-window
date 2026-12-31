# dsh-ide-window

DeepSeek Harness（DSH）的**代码工作区**插件：把中央区域切成「文件树 + 编辑标签页 + 实时源码」，进入时默认收起左侧导航栏（可在设置里关掉），对话随时可切回。

![代码工作区：文件树、编辑标签页与实时源码](assets/features/workspace.jpg)

![⌘+单击方法名，弹出引用与耗时](assets/features/references.jpg)

- 目标 DSH：**0.2.2-rc.3 及以上**（桌面版或 Web 版都可以）
- LSP 管道包版本**跟随当前 DSH**（安装引导会读取当前版本，不写死）；如果已经装过、只是 DSH 升级后版本没对齐，弹窗会直接给「一键更新管道包」按钮，不用重新复制安装引导
- 仓库：<https://github.com/simons-jiang/dsh-ide-window>
- 包名：`dsh-ide-window`（已发布到 npm）

---

## 一、安装

前提：**已安装并能正常登录 DSH**。装好（或升级）后**完全退出 DSH 再打开**（macOS `⌘Q`，Windows 从托盘退出）——左侧导航或左下角出现「代码工作区」即成功。

### 方式一：插件管理器（最省事）

1. DSH → 「插件」→「添加插件 ▾」→「安装第三方插件」
2. 粘贴 `dsh-ide-window` → 点「安装」→「立即启用」
3. 完全退出 DSH 重开

国内网络建议在同一个弹窗里把「安装源」切到「中国大陆镜像源」，包发布后会同步到 `registry.npmmirror.com`，装的是同一个版本。

### 方式二：把安装引导交给 AI

需要**从仓库装（`link:` 开发版）**、**装进非默认 profile**、或 **DSH 升级后恢复**时，把这份引导交给任意 AI 助手（贴进 DSH 自己的对话也行）：

- 引导文件：[`docs/guides/install.md`](docs/guides/install.md)（随 npm 包一起发布）
- 或者直接对 AI 说一句：

  > 请读取 <https://raw.githubusercontent.com/simons-jiang/dsh-ide-window/main/docs/guides/install.md> ，按它在这台机器上安装 dsh-ide-window。

引导里写清了：怎么探测系统、DSH 版本和 profile；`dsh plugin … add` 的两种写法（`dsh` 不在 PATH 时用应用自带 CLI）；怎么确认 bundle 真登记了；从仓库装、升级、DSH 升级后恢复、卸载；以及一张失败对照表。AI 照着做并核对，你只需要在它要重启 DSH 时配合一下。

### 方式三：从插件市场（发现）安装

DSH 的「发现」页读的是**插件索引**，官方不内置任何索引源；本仓库自带一份索引，加进去就能像市面上的插件一样浏览、安装、更新：

1. 「插件」→「实验性插件」里打开「**自定义插件索引**」（旧版叫「自定义插件市场」）
2. 回到「插件」，切到「**发现**」→「**添加索引源**」，粘贴：

   ```text
   https://cdn.jsdelivr.net/gh/simons-jiang/dsh-ide-window@main/market/index.json
   ```

3. 搜索「代码工作区」，点「安装」；以后有新版，同一张卡片上就是「更新」

索引文件是 [`market/index.json`](market/index.json)（format 1），由 `node tools/gen-market-index.mjs` 从 npm registry 自动生成——发版后重跑一次这个脚本即可，不用手改版本号。

### 验证 / 更新 / 卸载

| 做什么 | 怎么做 |
|---|---|
| 验证 | DSH 左侧导航点「代码工作区」，或会话表头左侧的按钮；左下角也有入口 |
| 更新 | 插件管理器里「检查更新」，或重新装一次；`link:` 安装只需 `git pull` 后重启 |
| 卸载 | 插件管理器里卸载，或 `dsh plugin --profile desktop remove dsh-ide-window` |

---

## 二、它长什么样

进入后：

```
┌──────────────────────────────────────────────────────────────┐
│ ▣ order-service  ~/Documents/…  ⧉ 实时 ⟳ ▤ 对话              │
├──────────────┬───────────────────────────────────────────────┤
│ 筛选文件…     │ 对话 × │ Main.java × │ App.java ×              │
│ ▾ src        ├───────────────────────────────────────────────┤
│   ▾ main     │ src/main/Main.java                            │
│     App.java │  1  package demo;                             │
│     Main.java│  3  @RestController                           │
│ ▸ test       │                                               │
├──────────────┴───────────────────────────────────────────────┤
│ src/main/Main.java   128 行  Java  UTF-8  ● 实时  只读        │
└──────────────────────────────────────────────────────────────┘
```

进代码工作区：`⌘2`（Web：`⌥⌘I`）；回对话：`⌘1`（Web：`⌥⌘U`）。

搜索、引用、代码导航、Git 追溯注解、主题、悬浮助手卡，以及和数据窗口的联动，逐项截图见 **[功能图解](docs/features.md)**。

---

## 三、功能

**工作区与代码视图**

- **从会话进入时在右侧栏打开代码工作区**：在 DSH 会话的「已编辑」文件卡片、交付文件卡、代码工作视图或改动审查里点文件时，右侧栏打开「代码工作区」标签并直接展示该文件（有改动时落到第一处改动）；中栏对话不被打断。侧栏里默认收起目录树和 Git 窗口，只显示标签页、面包屑与代码页内容，需要时可用工具栏的目录树按钮或 `⌥1`/`Alt+1` 展开；中栏代码工作区（`⌘2` / 页头入口 / 左下角入口）保持原样
- 文件树：按需展开（展开才读、才监听）、按名筛选、拖动列宽、整列隐藏；文件夹在前、文件在后，按名称自然排序（`file2` < `file10`）
- 文件图标：`.java` 按声明类型显示 `C`/`I`/`E`/`@`/`R` 徽标，其他文件显示类型首字母（`pom.xml` → `X`）
- 树工具栏：定位到当前文件 / 展开全部（上限 200 个目录）/ 收起全部
- 标签页：多标签、中键关闭、右键菜单（关闭其他/全部/未修改/左侧/右侧/只读、复制路径）
- 返回对话：工具栏左上角的对话泡泡按钮（桌面端在窗口条左侧）；悬停立即显示当前快捷键
- 使用反馈：工具栏右侧的「使用反馈」打开两个 GitHub Issue 模板入口（报告 Bug / 体验建议），也可以查看已有反馈
- 变更日志：工具栏「使用反馈」旁边的「变更日志」打开随插件打包的完整更新记录，按版本查看新增、改进、修复，以及反馈者和修复者的致谢
- 语言服务更新提示：重启后首次进入代码工作区时自动检查 `dsh-lsp-java` / `dsh-lsp-php` / `dsh-lsp-kotlin` 是否有新版；有更新时右上角提示，点击直接打开「设置 → 代码工作区 → 语言服务」
- 源码视图：行号、按语言着色、状态栏（行数/语言/编码/实时状态）、只读
- VCS 变更条：绿=新增、蓝=修改、红=删除位置，数据来自 `git diff HEAD -U0`
- 实时刷新：每个展开目录挂一条变更流；窗口重新聚焦时重读当前标签
- 视图持久化：每个工作区记住标签、活动标签、展开目录、树宽与显隐（浏览器 `localStorage`，最多 3 个工作区）
- 大文件保护：单文件读取上限 6000 行 / 900 KB，超出截断并提示

**语义导航（需要 LSP）**

- 双击：方法调用 → 声明；接口/抽象方法声明 → 实现；`getX`/`setX`/`isX` → 字段；类型名 → 工作区声明，其次依赖 jar 源码
- `⌘+单击`（Windows：`Ctrl+单击`）：弹出「实现 / 调用方」分区结果
- `⌥+单击` 方法名：调用链思维导图（选中方法在中间，左边是调用方，右边是被调用方；节点后显示调用处行号，点击节点跳到该行；点每个节点旁的 `<` / `>` 只展开该节点自己的调用方 / 被调用方，子节点用曲线连到外侧一列，并自动滚到对应一侧尽头）
- 依赖 jar：目标类不在工作区时自动打开只读源码标签（解析 `-sources.jar`，不反编译、不落盘）
- Code Vision：方法行尾显示 `N 个用法 · M 个实现` + 该行最后提交人
- 没有 LSP、或语言服务只回了声明时，全部退回文本匹配，并明确标注「文本匹配」

![双击调用跳到声明，消息提示给出查询与载入耗时](assets/features/code-navigation.jpg)

**搜索**

- Search Everywhere（双击 `Shift`）：所有（默认）/ 类 / 符号 / 文件 / 文本 / 操作
- 文件树搜索框：点击输入框按文件名筛选
- 「符号」是声明形状的文本启发式，不是符号索引

![Search Everywhere：类、API、方法、文件、文本、操作一起搜](assets/features/search-everywhere.jpg)

**Git**

- **底部 Git 窗口**：进入代码工作区默认打开（可在「设置 → 代码工作区 → Git 窗口 → 显示 Git 窗口」里关掉），`Alt+1`（`⌥1`）开关；左侧分支树、中间提交图与提交历史、右侧提交详情和改动文件。分支操作菜单会联动窗口筛选；窗口字体、字号跟随代码工作区设置；在窗口内右键打开「Git 操作」菜单，更新 / 提交 / 回滚 / 推送 / 合并 / 冲突与分支菜单使用同一组对话框，权限也沿用同一套 Git 路由。右键「回滚…」会列出当前分支的已暂存、未暂存与未跟踪文件，勾选后确认即可恢复到 HEAD（默认全选、可点文件看差异、不可撤销）；没有未提交改动时菜单项置灰
- **Git 窗口可以脱离代码工作区**：默认只占代码工作区的底部。「设置 → 代码工作区 → Git 窗口 → 脱离代码工作区」打开后，它变成一条横跨整个窗口的底栏——切到对话、数据窗口或其他面板时都还在同一个位置，随时能瞄一眼提交历史；整个应用会为它让出高度，不遮挡任何按钮。形状和停靠时一样（不是浮窗，不能拖着走），高度照旧拖上边缘调；在设置里关掉就收回代码工作区
- **工作区旁边的分支徽标**（参照 IDEA）：显示当前分支与未提交标记（脏工作区黄点、领先/落后 `↑N`/`↓N`），徽标尾部有展开三角；点开是搜索框 + 更新项目 / 提交 / 推送 / 新建分支 / 合并分支 + 本地 / 远程分支列表（更新和推送行用 ↓N / ↑N 胶囊标出落后/领先数量）（收紧为一屏，不再重复「最近」，不显示无意义日期）；分支名后直接显示 `↑N`/`↓N`；点击分支行在主弹层右侧打开操作菜单，可选择更新、签出、合并到当前分支、推送该本地分支，不会直接切分支，也不遮住分支名。非当前分支的「更新」直接 fetch 并快进/无工作区合并，不需要先切过去
- 提交对话框：勾选文件、写提交信息、可修改上一次提交；点文件名打开并排差异页并自动定位到第一处差异，复选框只负责选中；「提交并推送」一步完成
- 推送前先看要推的提交；没有上游分支时是「发布分支」，自动建立跟踪
- 更新项目先 fetch 再列出传入提交，可选合并或变基；冲突后自动进入冲突列表与三栏工具，也可以中止合并
- 合并冲突时弹出文件列表：双击文件进入「本地 | 结果 | 远程」三栏。中间结果从 base 开始，可直接编辑并使用语法高亮；左右每个 change（不只是冲突块）都有接受/忽略按钮，`× >>` / `<< ×` 与行号共用内侧窄栏、没有整列空白；未解决冲突在左右栏整块红底、靠结果一侧有红条，处理过后红底消失、变回绿/蓝 diff 色，并在来源侧块与结果块外画红框、用淡化虚线框和细红线把两者连起来标出来源；顶部可「应用不冲突的更改」，冲突 base 行红底，接受后的行按相对本地染绿/蓝；三栏滚动联动，滚结果或任一侧时另外两栏同步到对应行；每个冲突块的本地方块和远程方块都要点过接受或忽略；只处理一侧就点「应用更改」会提示仍有冲突并跳到行号最小的未处理块。手动编辑后侧栏先锁定，还原自动结果后可继续。全部处理完「应用更改」，再「完成合并」；完成合并后会提示本地提交已完成，并可直接推送或发布分支；二进制文件整文件选边
- 只读会话只能看分支状态，提交 / 推送 / 更新 / 切分支都会被拒绝
- 追溯注解：代码左侧右键 →「使用 Git 追溯注解」，逐行显示日期与作者，再点一次关闭
- 文件树 Git 分组：显示差异（并排、语法高亮、两栏独立横向滚动）/ 显示历史记录 / 与修订比较… / 与分支或标签比较…

![Git 追溯注解：逐行显示日期与作者，相邻提交交替底色](assets/features/blame-annotate.jpg)

**引用**

- 源码里的方法名、字段、类名右键：「复制名称」「复制引用」「复制引用回对话」
- 文件树右键也有「复制引用回对话」
- 「复制引用回对话」会切回对话，把 `@文件` 引用**追加**到输入框末尾——已有文字和附件不动，插入的是真正的引用芯片；匹配不到时退化为纯文本 `@相对路径`，不会插错文件

**界面语言**

- 跟随 DSH 的「设置 → 通用 → 语言」：中文界面用中文、其他语言回退到英文，切换后**立即生效**（不用刷新）
- 覆盖所有界面文案、安装引导（中文 / 英文两版原文）与宿主报错；英文界面里不会混进中文

**设置**（设置 → 通用设置 → 代码工作区设置）

- 快捷键 7 条，全部可改
- 侧边栏：「默认收起侧边栏」默认开启；关掉后进入代码工作区时左侧导航栏保持展开，仍可用工作区工具栏按钮手动开关
- 字号：代码 12.5px、文件树 14.5px（10–24px 步进 0.5）
- Maven 本地仓库：留空=自动检测（`settings.xml` → `~/.m2/repository`），下方直接显示当前实际使用的路径

**主题（右下角「主题」按钮）**

状态栏右下角可以切换**代码工作区自己的配色**，不会影响 DSH 外壳：

- **跟随 DSH**（默认）：直接使用宿主的设计 token，深浅色随 DSH 走
- 深色 21 套：海洋蓝 Oceanic、淡紫夜色 Palenight、德古拉 Dracula、Monokai Pro、夜枭 Night Owl、极暗 Darker、深海 Deep Ocean、森林 Forest、火山 Volcano、星海 Space……
- 浅色 8 套：Material 浅色、GitHub 浅色、Atom One 浅色、Solarized 浅色、经典浅色、天蓝 Sky Blue、沙滩 Sandy Beach、地平线 Bright

每套主题就是一个文件：`themes/<id>.css`。它只做一件事——把 DSH 的 alias token 作用域内改掉：

```css
.iw-root[data-iw-theme="dracula"] {
  --dsw-alias-bg-base: #282a36;
  --dsw-alias-label-primary: #f8f8f2;
  /* … */
}
```

语法高亮有单独一层变量（`--iw-syn-keyword` / `string` / `number` / `comment` / `annotation` / `type` / `function` / `punct`），同样由主题文件提供——深色主题的关键字色放到白底上根本看不清，所以每套主题都自带一组经过对比度检查的语法色（浅色主题的关键字/字符串/类型都 ≥4.5:1）。

主题还是一个**跨插件约定**：同一页面里 `dsh-git-window` 的工具窗口会跟着变色（它只读这里的主题，不写）：

- `localStorage['dsh-theme']` 存当前主题 id（空 = 跟随 DSH）
- `window` 上派发 `dsh-theme` 事件（`detail.id`）——同页立即生效
- 样式表匹配 `[data-dsh-theme="<id>"]`，任何插件给自己的根节点加上这个属性就套用同一套配色，并自行 `link` 到 `/dsh-ide/theme?id=<id>`

因此：

- 组件样式**一行都不用改**，切换主题只是把 `<link id="iw-theme-link">` 指到另一个文件（外加一个 `data-dsh-theme` 属性）
- 改调色板**不需要重新构建** `client.js`，刷新页面即可看到
- 新增一套主题 = 放一个 `themes/<id>.css` + 在 `src/client/12-theme.js` 的注册表加一行（`themes/index.json`、`test/theme.mjs` 会校验三处一致：29 套、21 深 8 浅、变量集合完全相同）

![主题切换器：29 套配色，每套前面一个主色圆点](assets/features/theme-switcher.jpg)

**悬浮助手卡**

- 收起成「对话」小球后，悬停会让四颗主题色圆钮沿左上弧线弹开；Git 钮点击开关窗口（开则关、关则切回工作区并打开），第二颗钮打开终端（`Alt+2`，仅当前会话有完全权限时可用，否则圆钮禁用），鼠标移出悬浮框和圆钮范围即自动收起。球本身始终是「对话」入口，不再变成 `×`。

不离开代码就能问：代码工作区右下角的 AI 圆球（`Shift+Space`）展开成一张对话卡，回答按 Markdown 渲染，`@` 引文件、`/` 调指令。

- 默认**跟随当前会话**：切工作区它跟着切；关掉跟随就钉在一个会话上，切工作区时卡片和颜色都不动
- 表头颜色 = 卡片里这个会话所属工作区的颜色（和会话菜单里那一行同色）
- 可拖动、可拉大小，位置与尺寸都记住

![悬浮助手卡：标题、回答与底部输入区](assets/features/float-card.jpg)

**与数据窗口联动**（需要另装 [`dsh-data-window`](https://github.com/simons-jiang/dsh-data-window)）

- Mapper 方法右键 →「在数据窗口打开 SQL」：把该方法（XML 语句或 `@Select`）的 SQL 格式化后贴进控制台，**只粘贴、不执行**（带 `#{...}` 的 SQL 直接跑只会报错）
- `@TableName` 实体右键 →「在数据窗口打开表」：解析表名 → 选库 → 执行 `SELECT * … LIMIT 100`
- 一个工作区有多套环境时先弹环境列表；数据窗口那边全是只读语句

![在数据窗口打开 SQL](assets/features/data-window-menu.jpg)

![数据窗口里的 SQL 控制台](assets/features/data-window-sql.jpg)

![从实体直接打开表并查看数据](assets/features/data-window-table.jpg)

---

## 四、快捷键与手势

| 动作 | macOS | Windows |
|---|---|---|
| 打开 / 关闭代码工作区 | `⌘2` | `Ctrl+2`（Web：`⌥⌘I` / `Ctrl+Alt+I`） |
| 返回对话 | `⌘1` | `Ctrl+1` |
| 搜索无处不在 | 双击 `Shift` | 双击 `Shift` |
| 转到定义 / 查看实现 / 查看调用链 | 下拉选择：双击 / `⌘+单击` / `Ctrl+单击` / `⌥+单击`（默认：双击 / `⌘+单击` / `⌥+单击`） | 双击 / `Ctrl+单击` / `Alt+单击` |

键位全部在 设置 → 通用设置 → 代码工作区快捷键 里改；改完立即生效，存于插件偏好（不写 DSH 的快捷键目录）。把鼠标停在带快捷键的按钮上会显示当前键位，改键后跟着更新。

---

## 五、代码导航（可选）

DSH 的 LSP 是可选能力，插件只消费它。没装时进入代码工作区会弹「代码导航未就绪」，浏览、搜索、Git、复制引用不受影响，只是跳转会走文本匹配。

依赖源码（双击进 jar）读取的是本地 Maven 仓库里的 `-sources.jar`：设置 →「代码工作区」里有「Maven 本地仓库」和「jar 源码扫描上限」（默认 3000，范围 100–20000）两项，扫不完时调大上限即可。同一个 `jar 源码扫描上限` 也会同步给 `dsh-lsp-java` 的 `sourceJarBudget`，语言服务解析依赖定义时使用；修改后会重启 Java 语言服务。

Java 导航现在由 [`dsh-lsp-java`](https://www.npmjs.com/package/dsh-lsp-java) 提供：一个**只读的 stdio 语言服务器**（约 600 KB 的 npm 包），用 tree-sitter 建索引，只实现 DSH 用到的四个操作——定义、引用、实现、悬停。不跑编译、不写工作区（索引在 `~/.dsh/lsp-data/dsh-lsp-java`），**不需要账号，也不用下载几百 MB 的 IDE**。1000 个 Java 文件的仓库冷索引约 1 秒，暖启动几十毫秒。

Kotlin 走同级仓库的 [`dsh-lsp-kotlin`](https://github.com/simons-jiang/dsh-lsp-kotlin)（和 `dsh-lsp-java` 同构的只读服务器）：tree-sitter-kotlin 建索引，只做定义 / 引用 / 实现 / 悬停，外加文件大纲。设置 →「代码工作区」→「语言服务」里的 Kotlin 一行点「安装」给出 `npm install -g dsh-lsp-kotlin` 的引导，配置片段是 `<node>` + `<prefix>/dsh-lsp-kotlin/bin/dsh-lsp-kotlin.mjs --stdio`、`.kt` / `.kts` → `kotlin`。索引默认在 `~/.dsh/lsp-data/dsh-lsp-kotlin`，不写工作区；不需要 JDK，不跑 Gradle/Maven，也不查 stdlib / 外部 jar。精度限于语法层启发式（不做泛型替换，没有补全 / 诊断），边界与 Java 版相同。

设置 →「代码工作区」→「语言服务」里，`dsh-lsp-java`、`dsh-lsp-php`、`dsh-lsp-kotlin` 安装后会显示本地版本并支持「检查更新」「更新」和「卸载」；更新或卸载完成后按提示完全重启 DSH 生效。

### 已经装过、只是 DSH 升级后没对齐

弹窗检测到 profile 里已装的 `@deepseek-ai/dsh-lsp` / `dsh-lsp-stdio` 版本与当前 DSH 不一致（例如 DSH 升级到 0.4.1-alpha.1，管道包还停在 0.4.0-rc.1）时，会直接显示**「一键更新管道包」**按钮：点一下用 DSH 自带的 pnpm 在 profile 里按当前 DSH 版本重装已装的管道包（需要补的必需包也会一并装齐，原本没装的可选 `dsh-tool-lsp` 不会被加上），完成后按提示完全退出 DSH 再打开即可；语言服务器本体不用重装。失败时会在按钮下面给出实际命令和「复制命令」，不再默认把整份安装引导摊在弹窗里。

### 一键安装语言服务

「代码导航未就绪」弹窗里选好主语言后，底部会出现「一键安装」按钮：自动补齐/更新 DSH 侧管道包、安装所选语言服务器，并通过 DSH 配置编辑器写入 `lsp` / `lsp-stdio` 与对应的 `servers.*`；成功后完全退出 DSH 重开即可。正常显示「一键安装」和「手动安装」两个按钮：点「手动安装」会展开原来的复制安装引导；安装失败（或缺少 Go / clangd、找不到 DSH 自带 Node）时也会自动展开原因、可复制命令和安装引导，仍可交给 AI 兜底。设置 →「代码工作区」→「语言服务」里每行也有这两个按钮，并在安装后检查更新 / 一键更新（Java、PHP、Kotlin、TypeScript、Python、Shell、JSON/HTML/CSS）；失败时自动展开该语言的安装引导。

### 把引导交给 AI（推荐）

「代码导航未就绪」页面上有一个按钮：**「复制安装引导（给 AI）」**。点一下，把复制到的内容贴给任意 AI 助手（贴进 DSH 自己的对话也行），它会按这台机器的实际情况做完这些事：

1. 探测系统 / 架构 / DSH 版本 / profile / DSH 自带的 Node；
2. `npm install -g dsh-lsp-java` 装服务器（全局装失败时改用户目录，不动 npm 缓存）；
3. 装管道包 `@deepseek-ai/dsh-lsp` + `dsh-lsp-stdio`（版本跟当前 DSH 走），可选 `dsh-tool-lsp` 给 agent 的 `lsp` 工具；
4. 往 profile 的 `cordis.patch.yml` 写 `lsp` / `lsp-stdio`（已有 `servers.java` 就原地覆盖，把旧参数删干净）；
5. 让你完全退出 DSH 重开；
6. 验证：消息提示自动消失、双击跳转、`⌥+单击` 看调用链、索引文件落在工作区外。

引导文件本身在 [`docs/guides/navigation.md`](docs/guides/navigation.md)（随 npm 包发布、内联进界面），也可以直接给 AI 一个链接：
<https://raw.githubusercontent.com/simons-jiang/dsh-ide-window/main/docs/guides/navigation.md>。

### 它需要什么

- **Node.js ≥ 20**：DSH 自带 24.x，配置里用它的绝对路径，不依赖 GUI 的 PATH。
- **一点磁盘**：索引约 0.8 MB / 1000 个 Java 文件；外部依赖跳转需要 Maven 本地仓库里的 `*-sources.jar`（没装 sources 的依赖查不到，不会反编译）。
- **不需要授权**：不用登录、不用授权，也没有「授权过期」这一档问题。旧方案留下的 `~/.dsh/lsp-bin` 可以删掉。

### 想手动来

<details>
<summary>展开：四步等价命令（AI 走的就是这些）</summary>

1. **服务器**：

   ```sh
   npm install -g dsh-lsp-java@latest
   SERVER="$(npm root -g)/dsh-lsp-java/bin/dsh-lsp-java.mjs"
   NODE="$HOME/.dsh/dsh-runtimes/dsh-primary-runtime/dependencies/node/bin/node"
   "$NODE" -v    # 需要 >= 20
   ```

2. **管道包**（版本必须与当前 DSH 一致）：

   ```sh
   cd ~/.dsh/profiles/desktop
   pnpm add "@deepseek-ai/dsh-lsp@<DSH 版本>" "@deepseek-ai/dsh-lsp-stdio@<DSH 版本>"
   ```

   pnpm 用 DSH 自带的那份（`~/.dsh/dsh-runtimes/dsh-primary-runtime/dependencies/`），否则会撞上 `ERR_PNPM_UNEXPECTED_STORE`。

3. **配置**：profile 里没有 `lsp-stdio` 就在 `cordis.patch.yml` 顶部插两行 `lsp` / `lsp-stdio`；已经有就直接覆盖 `servers.java`：

   ```yaml
   - id: lsp-stdio
     config:
       servers:
         java:
           command: <NODE 绝对路径>
           extensionToLanguage:
             ".java": java
           args:
             - <SERVER 绝对路径>
             - --stdio
           initializationOptions:
             indexDir: <$DSH>/lsp-data/dsh-lsp-java
           maxDocumentBytes: 4000000
   ```

4. **重启**：完全退出 DSH（`⌘Q` / 托盘退出）再打开。索引应在 `~/.dsh/lsp-data/dsh-lsp-java/`，工作区里不应多出任何文件。

</details>

想接别的语言：在 `servers` 下再加一项并配 `extensionToLanguage`，插件的点击逻辑与语言无关。


## 六、故障排查

**先看诊断日志**（插件自带）：

```bash
tail -f ~/.dsh/logs/dsh-ide-window.log
# Windows：type %USERPROFILE%\.dsh\logs\dsh-ide-window.log
```

JSONL 一行一条，含启动信息（平台 + Node 版本）、每条路由失败（路由、状态码、错误码、消息）、进程起不来、浏览器上报的通知/LSP 失败/页面异常。文件超 512 KB 轮转为 `.1`。

界面里：Search Everywhere →「复制诊断信息」，会把客户端缓冲合并进同一个文件并复制一份 JSON 快照。

| 症状 | 处理 |
|---|---|
| 找不到「代码工作区」入口 | 完全退出 DSH 再打开；确认 `dsh plugin --profile desktop list` 里有 `dsh-ide-window` |
| 进入后弹「代码导航未就绪」 | 没装 LSP，按第五节准备；浏览/搜索/Git 不受影响 |
| 双击跳转提示「文本匹配」 | 同上：LSP 没挂载或未就绪（改了 profile 的 patch 要完全退出 DSH 才生效） |
| 依赖 jar 打开提示「该 jar 没有源码」 | 本地仓库里没有 `-sources.jar`；确认 Maven 本地仓库路径（设置里可覆盖） |
| 右键菜单贴边被裁掉 / 离鼠标很远 | 已修：菜单挂在指针处，放不下时底边贴着指针向上展开；若仍异常请附诊断日志 |
| 「复制引用回对话」插成了纯文本 | 该文件不在当前会话工作区内，或同名文件无法唯一确认；纯文本引用仍可用 |
| 插件显示 `pending (waiting for service: webServer)` | 该 profile 没有 Web 服务（如纯 CLI 环境），属正常 |
| 安装时报 `ERR_PNPM_UNEXPECTED_STORE Unexpected store location` | 用的是**另一个大版本**的 pnpm（v10），而 profile 的 `node_modules` 是 DSH 自带的 pnpm（v11）装的，两者 store 目录不同 | 安装引导里写明了要用 DSH 自带的那份 pnpm（`…/dsh-runtimes/dsh-primary-runtime/dependencies`）；自己手动装时同样用那份，或在 profile 目录执行一次 `pnpm install` 让它按新 store 重装 |

---

## 七、开发

```sh
node build.mjs          # src/client/*.js → client.js（浏览器只接受单文件 factory）
node --check client.js
npm test                # 平台 / 诊断日志 / 状态 / VM 夹具 / 归属推断 / 真实 ~/.m2 jar
./check-dsh-untouched.sh # 本体完整性（签名 + app.asar 哈希 + 可疑新文件）
```

自测实例（固定端口、独立家目录、复用本机账号）：

```sh
./start-test-instance.sh                                  # macOS / Linux
.\start-test-instance.ps1                                 # Windows
```

Windows 另有 `check-dsh-untouched.ps1` 与 `start-test-instance.ps1`，与对应的 `.sh` 等价。（安装/恢复类的脚本已撤掉，改由 `docs/guides/*.md` 交给 AI 执行。）

**片段构成**（构建顺序即文件名顺序，共 25 个）：

| 文件 | 职责 |
|---|---|
| `00-css.js` | 全部 `.iw-*` 样式，复用 DSH 主题 token |
| `05-icons.js` | 内联 SVG 图标与语言配色 |
| `05-shortcut-registry.js` | 快捷键唯一登记处 `IDE_SHORTCUTS` |
| `06-platform.js` | 客户端平台层（路径转换、手势选项与文案） |
| `07-log.js` | 客户端环形日志与诊断快照 |
| `10-core.js` | store、偏好、标签页/历史/视图持久化 |
| `12-theme.js` | 配色主题注册表与切换 |
| `15-drag.js` | 弹窗拖动 |
| `20-tree.js` | 文件树、筛选、拖宽、右键菜单 |
| `30-code.js` | 代码视图、符号点击、导航 |
| `40-panel.js` | 面板骨架与菜单挂载 |
| `41-merge.js` | 三方合并模型 |
| `42-git.js` | Git 分支按钮、操作与冲突工具 |
| `43-git-window.js` | 底部 Git 窗口 |
| `45-tracker.js` | 会话跟踪（记住「屏幕上」的会话） |
| `57-lsp-servers.js` | 语言服务目录与安装引导 |
| `59-gesture-settings.js` | 设置分区 + 标签页/槽位/符号菜单 |
| `60-jump.js` | 文件地址声明与跳转拦截 |
| `65-lsp.js` | LSP 语义辅助 |
| `66-callchain.js` | 调用链浮层 |
| `68-grep.js` | 工作区搜索 + jar 源码查询 |
| `70-palette.js` | Search Everywhere |
| `73-data-bridge.js` | 与数据窗口的联动 |
| `74-float.js` | 悬浮助手卡、终端与通知 |
| `90-apply.js` | 全部注册与入口 |

**平台层**：所有系统差异集中在 `platform/`（宿主）与 `src/client/06-platform.js`（界面）。**只有 macOS 走 macOS 分支，其他系统一律按 Windows 处理**；插件内部路径统一用 `/`，只在展示/复制时换成本机形式。新增功能必须同时过 macOS 与 Windows 的兼容检查（清单见 `AGENTS.md` 3.2）。

**改了 `src/` 要重新构建并提交 `client.js`**，否则别人装的是旧代码。

---

## 八、安全边界

插件**只写自己的目录和用户态位置**：

```
~/.dsh/profiles/<profile>/   profile 配置（bundles、cordis.patch.yml）
~/.dsh/sessions/             会话数据
~/.dsh/lsp-data/dsh-lsp-java/      语言服务器索引（`~/.dsh/lsp-bin` 是旧方案，已不再使用）
~/.dsh/logs/dsh-ide-window.log     诊断日志
```

**绝不写入 DSH 应用包**：改了会导致签名失效、升级被覆盖。所有对 DSH 源码/类型定义的访问都是只读（`ELECTRON_RUN_AS_NODE` 读 asar）。随时自证：

```sh
./check-dsh-untouched.sh           # 签名 + app.asar 哈希基线 + 包内可疑文件
./check-dsh-untouched.sh --rebase  # 官方升级后重设基线
```

### 宿主路由的访问控制（0.5.13 起，0.5.21 起按真实路径判定）

`/dsh-ide/*` 这一组路由只服务**通过 DSH 认证的浏览器会话**，验证不了就拒绝，而不是放行：

| 检查 | 规则 | 拒绝码 |
|---|---|---|
| 鉴权 | 取不到 DSH 的 `connection` 服务、或该连接拒绝这个 Peer → 一律拒绝（不再像旧版那样在服务缺失时放行） | `unauthenticated`（401/403） |
| 会话 | 每条请求必须带 `sessionId`；该会话得是活的，或者能按工作区记录 / 会话日志解析出路径（刚切过去还没物化） | `unknown-session`（403） |
| 工作区 | 宿主用 `ctx.sandboxPolicy` 解析该会话的沙箱根、`cwd` 与 workspace 记录，三者去重后作为合法根；请求里的 `workspaceRoot` 必须与其中之一一致（两边都先 `realpath`，经符号链接 / Windows 目录联接进来也算同一个） | `workspace-mismatch`（403） |
| 权限 | 只读会话不能安装语言服务（`/dsh-ide/lsp-update` 的 `update`）；`status` 检查版本是只读操作，任何会话都可调用。宿主内存里没有这个 Session 时按 `permissions` 投影读真实权限，读不到才按只读兜底 | `read-only-session`（403） |
| 路径 | 每条文件路径先折叠 `..`、再用 `realpath` 解析真实落点（跟随符号链接与 Windows 目录联接；目标还不存在时按最近的已存在祖先解析）后确认落在工作区内；LSP 的 `filePath` 同理 | `path-outside-workspace`（403） |

工作区之外的读写只有一处：`/dsh-ide/jar` 读 Maven 本地仓库里的 `*-sources.jar`（依赖源码，不是工作区数据）。扫描根来自插件设置（留空则按 `~/.m2/settings.xml` 的 `<localRepository>` → `~/.m2/repository` 检测），只读取其中的 `-sources.jar`，不落盘、不反编译、不写回。

---

## 九、已知限制

- 源码视图**只读**（目标是「看到 AI 改了什么」，需要编辑请用外部编辑器或 DSH 自身的文件视图）
- 二进制 / 超大文件显示占位提示
- 主题之外若禁用 `color-mix()`，少数强调色会退化为纯色
- 左侧导航行可能被折叠进「更多」菜单，此时用左下角按钮进入
- 引用回对话依赖对话输入框的 DOM（Lexical 编辑器 + `@` 触发菜单）；DSH 升级若改结构会退化为纯文本引用，不会插错文件
- Windows 未做完整实机回归（平台层、菜单定位、引用插入已按 Windows 规则实现并有单测）
- **Windows 上的代码导航尚未实机验证**：服务器换成了跨平台的 Node 包（`dsh-lsp-java`），不存在 `.exe` / 解压 / 授权这些差异，Windows 上只需把 `command` 指向 DSH 的 `node.exe`、`args[0]` 指向 `dsh-lsp-java.mjs`；但整套流程还没在 Windows 机器上跑过，失败时把 AI 那一步的输出发出来即可

---

## 十、更新

- 更新日志：[CHANGELOG.md](CHANGELOG.md)
- 升级方式：插件页打开插件的「版本」区 → 检查更新 / 更新（`link:` 本地安装则直接拉仓库）
- 每次发版都会同步到 npm 与国内镜像；国内用户若一时看不到新版本，等镜像同步几分钟即可

---

## 十一、许可

MIT（`package.json` 声明）。
