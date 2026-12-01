# 插件安装引导（给 AI 用）

> **这份文件是给 AI 助手读的，不是给用户读的。** 用户会把整段贴给你，请你把
> `dsh-ide-window`（DSH 的 IDEA 风格代码工作区插件）装进他的 DSH、或者把它升级/恢复到可用状态。
> 命令由你执行，解释一句话就够；每一步失败就停下来报告卡在哪一步。

## 0. 先看清这台机器

| 要探明 | macOS | Windows |
|---|---|---|
| DSH 是否安装 | `ls "/Applications/DeepSeek Harness.app"` | `Test-Path "$env:LOCALAPPDATA\Programs\DeepSeek Harness\DeepSeek Harness.exe"` |
| DSH 版本 | `defaults read "/Applications/DeepSeek Harness.app/Contents/Info.plist" CFBundleShortVersionString` | `(Get-Item "$env:LOCALAPPDATA\Programs\DeepSeek Harness\DeepSeek Harness.exe").VersionInfo.ProductVersion` |
| profile 名 | 默认 `desktop`；`ls ~/.dsh/profiles` | `dir %USERPROFILE%\.dsh\profiles` |
| 是否已装本插件 | `ls ~/.dsh/profiles/<profile>/node_modules/dsh-ide-window` | 同上 |
| 已装版本 | `node -p "require('$HOME/.dsh/profiles/<profile>/node_modules/dsh-ide-window/package.json').version"`（Windows 换路径） | 同上 |

把结果先一行报给用户，再动手。

## 1. 装（从 npm，推荐）

DSH 的插件装在 profile 里。命令有两种写法，**优先第一种**：

```sh
# 1a. dsh 命令在 PATH 上时
dsh plugin --profile desktop add dsh-ide-window

# 1b. 不在 PATH（桌面版通常如此）：用应用自带的 CLI
ELECTRON_RUN_AS_NODE=1 "/Applications/DeepSeek Harness.app/Contents/MacOS/DeepSeek Harness" \
  "/Applications/DeepSeek Harness.app/Contents/Resources/app.asar/dsh/node_modules/@deepseek-ai/dsh/lib/bin.js" \
  plugin --profile desktop add dsh-ide-window
```

```powershell
# Windows 对应写法（PowerShell）
$app = "$env:LOCALAPPDATA\Programs\DeepSeek Harness\DeepSeek Harness.exe"
$cli = Join-Path (Split-Path $app) "resources\app.asar\dsh\node_modules\@deepseek-ai\dsh\lib\bin.js"
$env:ELECTRON_RUN_AS_NODE = '1'
& $app $cli plugin --profile desktop add dsh-ide-window
```

- 装完先别重启：先做第 2 步的核对。
- 用户如果更愿意点界面：让他打开 DSH →「插件」→ 搜索 `dsh-ide-window` → 安装。装完同样走第 2 步。

## 2. 确认它真的挂上了

两处都要看：

```sh
# (a) profile 的 package.json 里登记了 bundle
node -p "require('$HOME/.dsh/profiles/desktop/package.json').dsh.profile.bundles"
# 输出里应有 "dsh-ide-window"

# (b) 包本身存在
ls ~/.dsh/profiles/desktop/node_modules/dsh-ide-window/package.json
```

缺 (a) 时补登记（JSON 数组加一项即可，注意逗号）：

```sh
node -e '
const fs = require("fs"), p = process.env.HOME + "/.dsh/profiles/desktop/package.json"
const data = JSON.parse(fs.readFileSync(p, "utf8"))
data.dsh ??= {}; data.dsh.profile ??= {}; data.dsh.profile.bundles ??= []
if (!data.dsh.profile.bundles.includes("dsh-ide-window")) data.dsh.profile.bundles.push("dsh-ide-window")
fs.writeFileSync(p, JSON.stringify(data, null, 2) + "\n")
console.log(data.dsh.profile.bundles)
'
```

## 3. 重启并验证

1. 完全退出 DSH（macOS `⌘Q`；Windows 托盘图标 → 退出），重新打开。
2. 用户按 `⌘2`（Windows `Ctrl+2`）应进入代码工作区：左文件树 + 编辑区；`⌘1` 回对话。
3. 没反应就对照第 6 节。

## 4. 从仓库装（`link:` 开发版，用户明确要求时才用）

```sh
git clone https://github.com/simons-jiang/dsh-ide-window ~/dev/dsh-ide-window
# 然后用第 1 步的命令，把最后的 dsh-ide-window 换成：
#   link:~/dev/dsh-ide-window        （macOS）
#   link:C:\Users\<你>\dev\dsh-ide-window   （Windows）
```

`link:` 装法不参与版本检查：之后 `git pull` 即可更新，不用重装。

## 5. 升级 / 卸载

- **升级**：`dsh plugin --profile <p> add dsh-ide-window@latest`，或界面里「插件 → 版本 → 检查更新」。升级后重启。
- **卸载**：`dsh plugin --profile <p> remove dsh-ide-window`，或界面上卸载。卸载不会删代码工作区里用户自己的文件。

## 6. DSH 升级之后（插件突然没了 / 报错）

DSH 升级会换掉 profile 的依赖树，`link:` 之外的插件可能要重装：

1. 重跑第 1 步（装最新版插件）。
2. 如果用户装了**代码导航（LSP）**：服务器 `dsh-lsp-java` 是独立的 npm 包（不受 DSH 升级影响），但管道包 `@deepseek-ai/dsh-lsp` / `dsh-lsp-stdio` 的版本要跟着新 DSH 重装——把那份 `docs/guides/navigation.md` 引导再跑一遍最稳（索引在 `~/.dsh/lsp-data/dsh-lsp-java`，不用清理）。
3. 重启，按第 3 步验证。

## 7. 失败对照

| 现象 | 原因 | 处理 |
|---|---|---|
| `dsh: command not found` | 桌面版不把 CLI 放进 PATH | 用第 1 步的 `ELECTRON_RUN_AS_NODE` 写法 |
| `pnpm` 相关报错（`ERR_PNPM_*`） | 用了系统 pnpm，store 版本和 DSH 不一致 | 用 DSH 自带的 pnpm：`~/.dsh/dsh-runtimes/dsh-primary-runtime/dependencies/` 下的 node + pnpm |
| 装完重启后没有代码工作区入口 | profile 的 `bundles` 没登记 | 按第 2 步补登记 |
| `⌘2` 进去是空白 / 报错 | 客户端 bundle 是旧缓存 | 应用内 `⌘⇧R` 强刷，或重启 |
| 界面里「代码导航未就绪」横幅 | 与本插件无关 | 转到 `docs/guides/navigation.md` 那份引导 |
| 提示 DSH 版本不满足 | 插件要求 DSH ≥ 0.2.2-rc.3 | 先升级 DSH，再重装插件 |

## 8. 边界（务必遵守）

- 只写 `~/.dsh`（`profiles/`、`logs/` 等）与插件仓库目录。
- **绝不修改 DSH 应用本体**，也不改用户业务仓库的代码；不 `git commit`、不 `npm publish`。
- 装完用三句话交代：装了什么版本、现在什么状态、还差用户做什么（比如重启）。
