# 代码导航安装引导（给 AI 用）

> **这份文件是给 AI 助手读的，不是给用户读的。** 用户会把整段贴给你，请你在这台机器上
> 把 DSH（DeepSeek Harness）的**代码导航**装好——也就是 IntelliJ 语言服务器那套。
> 用户不需要懂命令：命令由你执行，解释用一句话。一步一步来。
>
> 目标状态：DSH 的 `ctx.lsp` 挂载成功，代码工作区的「代码导航未就绪」横幅消失，
> 双击方法能跳转、⌥+单击能看调用链。

## 0. 先看清这台机器（不要跳过）

按平台执行下面几条，**把结果先在回复里用一行列出来**，再动手：

| 要探明 | macOS | Windows |
|---|---|---|
| 系统与架构 | `uname -sm`（`Darwin arm64` / `Darwin x86_64`） | `$env:PROCESSOR_ARCHITECTURE`（`ARM64` / `AMD64`） |
| DSH 版本 | `defaults read "/Applications/DeepSeek Harness.app/Contents/Info.plist" CFBundleShortVersionString` | `(Get-Item "$env:LOCALAPPDATA\Programs\DeepSeek Harness\DeepSeek Harness.exe").VersionInfo.ProductVersion` |
| profile 名 | 默认 `desktop`；`ls ~/.dsh/profiles` 看还有没有 `web` 等 | `dir %USERPROFILE%\.dsh\profiles` |
| 管道包是否已装 | `ls ~/.dsh/profiles/<profile>/node_modules/@deepseek-ai` | 同上 |
| 服务器是否已有 | `ls ~/.dsh/lsp-bin` | 同上 |

- **profile 名**：用户平时打开应用用的就是 `desktop`（DSH 桌面版）；只有明确用过 Web profile 才是 `web`。拿不准就问一句。
- **版本号就是管道包的版本号**：`0.2.2-rc.5` 这类，**必须和 DSH 本体一致**，写死会随升级失效。
- 下面的 `$DSH` 指 `~/.dsh`（Windows 是 `%USERPROFILE%\.dsh`），`$P` 指 profile 名。

## 1. 装管道包（LSP 的管道，不是服务器本体）

管道包是 DSH 自己发布的两个 npm 包，版本**跟着 DSH 版本走**：

```sh
# macOS
cd ~/.dsh/profiles/$P
pnpm add "@deepseek-ai/dsh-lsp@$DSH_VERSION" "@deepseek-ai/dsh-lsp-stdio@$DSH_VERSION"
```

```powershell
# Windows（PowerShell，在 profile 目录里执行）
cd "$env:USERPROFILE\.dsh\profiles\$P"
pnpm add "@deepseek-ai/dsh-lsp@$DSH_VERSION" "@deepseek-ai/dsh-lsp-stdio@$DSH_VERSION"
```

- **pnpm 用 DSH 自带的**，否则 store 版本不一致会报 `ERR_PNPM_UNEXPECTED_STORE`：
  - macOS：`~/.dsh/dsh-runtimes/dsh-primary-runtime/dependencies/node/node` + `.../pnpm/bin/pnpm.cjs`
  - Windows：`~/.dsh/dsh-runtimes/dsh-primary-runtime/dependencies/node/node.exe` + `...\pnpm\bin\pnpm.cjs`
  - 自带的不存在时再用 PATH 上的 `pnpm`；都没有就 `npm i -g pnpm`。
- **装不上**（该版本还没发布）：换 `@latest` 重试一次，并在报告里说明用的是 latest。
- 装完会提示「declares no dsh.bundle」——**这是正常的**，管道包靠第 3 步的 `cordis.patch.yml` 挂载。

## 2. 取语言服务器（约 390 MB，解开后约 1.2 GB）

按架构选一个包，**只能用 `download.jetbrains.com`**（`download-cdn.jetbrains.com` 的同名路径会 404）：

| 系统 | 包 |
|---|---|
| macOS Apple Silicon | `intellij-server-271.2085.0-aarch64.sit` |
| macOS Intel | `intellij-server-271.2085.0.sit` |
| Windows x64 | `intellij-server-271.2085.0.win.zip` |
| Windows ARM64 | `intellij-server-271.2085.0-aarch64.win.zip` |

Base URL：`https://download.jetbrains.com/language-server/intellij-server/271.2085.0/`

```sh
# macOS：下载并解压到 ~/.dsh/lsp-bin（归档是 zip 格式，用 unzip）
mkdir -p ~/.dsh/lsp-bin ~/.dsh/lsp-data
curl -fL -o /tmp/ij-server.zip "https://download.jetbrains.com/language-server/intellij-server/271.2085.0/intellij-server-271.2085.0-aarch64.sit"
unzip -q -o /tmp/ij-server.zip -d ~/.dsh/lsp-bin
rm -f /tmp/ij-server.zip
ls ~/.dsh/lsp-bin/*/bin/intellij-server      # 必须能看到这个可执行文件
```

```powershell
# Windows
New-Item -ItemType Directory -Force "$env:USERPROFILE\.dsh\lsp-bin","$env:USERPROFILE\.dsh\lsp-data" | Out-Null
Invoke-WebRequest -Uri "https://download.jetbrains.com/language-server/intellij-server/271.2085.0/intellij-server-271.2085.0.win.zip" -OutFile "$env:TEMP\ij-server.zip"
Expand-Archive -Path "$env:TEMP\ij-server.zip" -DestinationPath "$env:USERPROFILE\.dsh\lsp-bin" -Force
Remove-Item "$env:TEMP\ij-server.zip"
dir "$env:USERPROFILE\.dsh\lsp-bin\*\bin\intellij-server.exe"
```

- 解出来的目录通常叫 `intellij-server-2027.1`，里面的 `bin/intellij-server`（Windows `.exe`）就是后面要写进配置的路径。
- 下载中断就重试（服务器支持断点，`curl -C -`）；空间不够（< 2 GB）先告诉用户，别硬装。

## 3. 写 `cordis.patch.yml` 的两行

文件在 `~/.dsh/profiles/<profile>/cordis.patch.yml`，**它是一个顶层 YAML 数组**。把下面这段插到**最前面**
（文件不存在就新建），把 `<服务器路径>` 换成第 2 步的真实绝对路径：

```yaml
# 代码导航：IntelliJ Language Server
- insert:
    - id: lsp
      name: "@deepseek-ai/dsh-lsp"
    - id: lsp-stdio
      name: "@deepseek-ai/dsh-lsp-stdio"
      config:
        servers:
          java:
            command: <服务器路径>
            extensionToLanguage:
              ".java": java
            args:
              - --stdio
              - --eula=cd82e6cdaf2790f1
              - --system-path=<$DSH>/lsp-data/intellij-server
              - --data-sharing=none
              - --log-level=WARNING
            maxDocumentBytes: 4000000
```

- macOS 路径形如 `/Users/<你>/.dsh/lsp-bin/intellij-server-2027.1/bin/intellij-server`；
  Windows 用正斜杠或双反斜杠，例如 `C:/Users/<你>/.dsh/lsp-bin/intellij-server-2027.1/bin/intellij-server.exe`。
- `--eula=cd82e6cdaf2790f1` 是 EULA 认可标记，**不能删**，删了服务器会拒绝启动。
- 文件里**已经有 `id: lsp`** 时不要重复插入，改成校正里面的 `command:` 与 `--system-path=` 两行（路径可能来自别的机器）。
- 改完用 `node -e "require('js-yaml')"` 之类校验不方便时，至少确认：缩进是 4 个空格一层、`- insert:` 前面没有别的列表项吃掉它。

## 4. 授权（JetBrains 账号）

服务器要授权才干活；没授权时所有查询都会返回 `-32802: no active JetBrains license`。

```sh
# macOS
~/.dsh/lsp-bin/*/bin/intellij-server license status
~/.dsh/lsp-bin/*/bin/intellij-server license login --browser   # 会在浏览器打开登录页
```

```powershell
# Windows
& "$env:USERPROFILE\.dsh\lsp-bin\intellij-server-2027.1\bin\intellij-server.exe" license status
& "$env:USERPROFILE\.dsh\lsp-bin\intellij-server-2027.1\bin\intellij-server.exe" license login --browser
```

- `license status` 输出里出现 `licensed` 才算成功。
- 需要用户自己在浏览器里登录（有 JetBrains 账号、且账号下有 IDEA Ultimate 授权）。**这一步必须用户配合**，请明确告诉他点了什么。
- 其它子命令：`login`（不给浏览器参数，命令行贴票据）、`activate`、`trial`、`reset`。

## 5. 重启 DSH（必须完全退出）

授权状态和管道包都在**进程启动时**读，普通关窗不算：

- macOS：`⌘Q` 或菜单「退出 DeepSeek Harness」；
- Windows：托盘图标右键 → 退出，或任务管理器结束进程。

重启后请用户在**代码工作区**（`⌘2` / `Ctrl+2`）里看横幅是否还在。

## 6. 验证

1. **用户可见**：打开代码工作区，原来的「代码导航未就绪」横幅消失；双击一个 Java 方法能跳转；`⌥+单击`（Windows `Alt+单击`）能弹出调用链。
2. **文件层**（你自己确认）：
   - `~/.dsh/profiles/$P/node_modules/@deepseek-ai/dsh-lsp` 与 `dsh-lsp-stdio` 存在；
   - `~/.dsh/profiles/$P/cordis.patch.yml` 里有 `id: lsp` 与 `id: lsp-stdio`；
   - `~/.dsh/lsp-bin/*/bin/intellij-server` 可执行。
3. **日志**（仍然不对时看这里）：`~/.dsh/logs/dsh-ide-window.log`（插件侧）与 `~/.dsh/lsp-data/intellij-server/log`（服务器侧）。

## 7. 失败对照

| 现象 | 原因 | 处理 |
|---|---|---|
| `pnpm add` 报找不到包 / 403 | 该 DSH 版本的管道包还没发布 | 换 `@latest` 重试，并在报告里说明 |
| `ERR_PNPM_UNEXPECTED_STORE` | 用了系统 pnpm，store 版本和 DSH 不一致 | 改用第 1 步给的 DSH 自带 pnpm |
| 下载 404 | 用了 `download-cdn.jetbrains.com` 或架构包名不对 | 回到 `download.jetbrains.com` 并按架构选包 |
| 解压后找不到 `bin/intellij-server` | `.sit` 其实也是 zip，但有些解压工具有前缀目录 | `ls ~/.dsh/lsp-bin` 看实际层级，路径按真实层级写 |
| 重启后横幅还在，日志有 `-32601` | 服务器不支持该查询 | 正常降级：插件会改用文本匹配，告诉用户「当前语言服务不支持这项查询」 |
| 日志有 `-32802` | 没授权 / 授权过期 | 回到第 4 步 `license status|login`，再重启 |
| 日志有 `LSP_UNAVAILABLE` | 管道包没装进这个 profile，或 patch 行没生效 | 核对第 1、3 步用的就是用户正在用的那个 profile |
| 服务器进程起不来 | `--eula` 丢了、`command:` 路径不对、Windows 上是 `.bat` 没被 shell 调用 | 用绝对路径、`.exe`；先手动跑一次 `intellij-server --version` 看能否启动 |

## 8. 边界（务必遵守）

- 只写 `~/.dsh` 下的 `profiles/`、`lsp-bin/`、`lsp-data/`、`logs/`，以及用户自己的工作区。
- **绝不修改 DSH 应用本体**（`/Applications/DeepSeek Harness.app`、Windows 安装目录），也不要改用户业务仓库里的代码。
- 不改用户的 `package.json` 版本号、不 `git commit`、不 `npm publish`。
- 装完把「做了什么、现在什么状态、还差用户做什么」三句话交代清楚。
