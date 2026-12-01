# 代码导航安装引导（给 AI 用）

> **这份文件是给 AI 助手读的，不是给用户读的。** 用户会把整段贴给你，请你在这台机器上
> 把 DSH（DeepSeek Harness）的**代码导航**装好——现在的 Java 语言服务器是
> [`dsh-lsp-java`](https://www.npmjs.com/package/dsh-lsp-java)：一个只读的 npm 包
> （约 600 KB），用 tree-sitter 建索引，索引放在**工作区之外**，不需要 JetBrains 账号、
> 不需要下载几百 MB 的 IDE。用户不需要懂命令：命令由你执行，解释用一句话。一步一步来。
>
> 目标状态：DSH 的 `ctx.lsp` 挂载成功，代码工作区的「代码导航未就绪」横幅消失，
> 双击方法能跳转、`⌥+单击` 能看调用链。

## 0. 先看清这台机器（不要跳过）

按平台执行下面几条，**把结果先在回复里用一行列出来**，再动手：

| 要探明 | macOS | Windows |
|---|---|---|
| 系统与架构 | `uname -sm`（`Darwin arm64` / `Darwin x86_64`） | `$env:PROCESSOR_ARCHITECTURE`（`ARM64` / `AMD64`） |
| DSH 版本 | `defaults read "/Applications/DeepSeek Harness.app/Contents/Info.plist" CFBundleShortVersionString` | `(Get-Item "$env:LOCALAPPDATA\Programs\DeepSeek Harness\DeepSeek Harness.exe").VersionInfo.ProductVersion` |
| profile 名 | 默认 `desktop`；`ls ~/.dsh/profiles` 看还有没有 `web` 等 | `dir %USERPROFILE%\.dsh\profiles` |
| 管道包是否已装 | `ls ~/.dsh/profiles/<profile>/node_modules/@deepseek-ai` | 同上 |
| 服务器是否已有 | `npm ls -g --depth=0 dsh-lsp-java` + `npm root -g` | 同上 |
| DSH 自带 Node | `~/.dsh/dsh-runtimes/dsh-primary-runtime/dependencies/node/bin/node -v` | `...\dependencies\node\node.exe -v` |

- **profile 名**：用户平时打开应用用的就是 `desktop`（DSH 桌面版）；只有明确用过 Web profile 才是 `web`。拿不准就问一句。
- **版本号就是管道包的版本号**：`0.2.2-rc.5` 这类，**必须和 DSH 本体一致**，写死会随升级失效。
- 下面的 `$DSH` 指 `~/.dsh`（Windows 是 `%USERPROFILE%\.dsh`），`$P` 指 profile 名，`$DSH_VERSION` 指第 0 步读到的版本号（如 `0.2.2-rc.5`）。
- `dsh-lsp-java` 只要求 Node >= 20；DSH 自带 24.x，直接用它，不依赖 PATH。

## 1. 装服务器（`dsh-lsp-java`，一个 npm 包）

```sh
# macOS
npm install -g dsh-lsp-java@latest
SERVER="$(npm root -g)/dsh-lsp-java/bin/dsh-lsp-java.mjs"
echo "$SERVER"; ls -l "$SERVER"        # 必须能看到这个文件
```

```powershell
# Windows（PowerShell）
npm install -g dsh-lsp-java@latest
$SERVER = (npm root -g) + "\dsh-lsp-java\bin\dsh-lsp-java.mjs"
$SERVER; Test-Path $SERVER
```

- **全局装失败不要 sudo 改 npm 缓存**（`EACCES` / `EPERM`，常见于缓存里有 root 拥有的文件）。
  改成装到用户目录，并把 `SERVER` 指到 `node_modules` 下：

```sh
npm install --prefix "$HOME/.local/lib/dsh-lsp" --cache "$HOME/.npm-cache-dsh" dsh-lsp-java@latest
SERVER="$HOME/.local/lib/dsh-lsp/node_modules/dsh-lsp-java/bin/dsh-lsp-java.mjs"
```

- 机器上已有源码仓库时也可以直接用源码路径（`SERVER=/path/to/dsh-lsp-java/bin/dsh-lsp-java.mjs`），
  但**必须先在包目录装过依赖**：`npm install --omit=dev`（或 `pnpm install --prod`）。
  只拷 `src/` 会报 `Cannot find module 'vscode-languageserver'`。
- 记下版本（报告里写清楚）：`npm ls -g --depth=0 dsh-lsp-java`。

`command` 那个 Node 也用**绝对路径**，优先 DSH 自带的（GUI 的 PATH 常常只有 `/usr/bin:/bin`）：

| macOS | `$DSH/dsh-runtimes/dsh-primary-runtime/dependencies/node/bin/node` |
|---|---|
| Windows | `%USERPROFILE%\.dsh\dsh-runtimes\dsh-primary-runtime\dependencies\node\node.exe` |

先跑一次 `<NODE> -v` 确认 >= 20；路径不存在就 `ls ~/.dsh/dsh-runtimes/*/dependencies/node/` 找实际的，
不要退回可能不存在的系统 `node`。

## 2. 装管道包（LSP 的管道，不是服务器本体）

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
  - macOS：`~/.dsh/dsh-runtimes/dsh-primary-runtime/dependencies/node/bin/node` + `.../pnpm/bin/pnpm.cjs`
  - Windows：`~/.dsh/dsh-runtimes/dsh-primary-runtime/dependencies/node/node.exe` + `...\pnpm\bin\pnpm.cjs`
  - 自带的不存在时再用 PATH 上的 `pnpm`；都没有就 `npm i -g pnpm`（用户目录，别 sudo）。
- **装不上**（该版本还没发布）：换 `@latest` 重试一次，并在报告里说明用的是 latest。
- 装完会提示「declares no dsh.bundle」——**这是正常的**，管道包靠第 3 步的 `cordis.patch.yml` 挂载。
- 想让 **agent 也能用 `lsp` 工具**（查定义/引用/实现/悬停）就顺带装
  `@deepseek-ai/dsh-tool-lsp@$DSH_VERSION`，并把它作为一条 `insert` 写进第 3 步的 patch；
  只给代码工作区用可以跳过。

## 3. 改 profile 的 `cordis.patch.yml`

文件在 `$DSH/profiles/$P/cordis.patch.yml`，**它是一个顶层 YAML 数组**。

### 情况 A：profile 里还没有 `lsp` / `lsp-stdio`

把下面这段插到**最前面**（文件不存在就新建），把 `<…>` 换成第 1 步探到的真实绝对路径：

```yaml
# 代码导航：dsh-lsp-java（只读 Java 语言服务器）
- insert:
    - id: lsp
      name: "@deepseek-ai/dsh-lsp"
    - id: lsp-stdio
      name: "@deepseek-ai/dsh-lsp-stdio"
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
              mavenRepo: <$HOME>/.m2/repository
            maxDocumentBytes: 4000000
```

### 情况 B：profile 里已经挂着 `lsp-stdio`（例如以前接的是 IntelliJ）

**不要重复 `insert`**，直接用 id 覆盖 `servers.java`：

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

原来的 IntelliJ 参数（`--eula=…`、`--system-path=…`、`--data-sharing=…`、`--log-level=…`）
和 `command: …/intellij-server` **全部删掉**：留着它们服务器要么起不来，要么仍是 JetBrains
那套、查询被拒（`-32802`）。旧配置里如果还有 `servers` 下的别的语言项，保留不动。

### 路径要点

- `command` 和 `args[0]` 必须是**绝对路径**：DSH 直接用 `spawn`，不经过 shell，`~` 和环境变量不会展开。
- `indexDir` 可省略，默认 `${DSH_HOME:-~/.dsh}/lsp-data/dsh-lsp-java`；写了必须是绝对路径，
  且**不能落在工作区里**（服务器会拒绝并回退到默认目录，同时在 stderr 告警）。
- `mavenRepo` 可省略（自动读 `~/.m2/settings.xml` 的 `<localRepository>` → `~/.m2/repository`）；
  只有仓库在别处才写。外部依赖的跳转依赖 `*-sources.jar`。
- `maxDocumentBytes: 4000000` 是 `dsh-lsp-stdio` 的单文件上限；服务器自身默认只解析 2 MB 的文件。
- 缩进是 4 个空格一层，`- insert:` 前面没有别的列表项吃掉它。Windows 路径用正斜杠最稳
  （`C:/Users/<你>/.dsh/...`），含空格时 YAML 里加引号。

## 4. 重启 DSH（必须完全退出）

profile 的 patch 在**进程启动时**读，普通关窗和刷新页面都不算：

- macOS：`⌘Q` 或菜单「退出 DeepSeek Harness」；
- Windows：托盘图标右键 → 退出，或任务管理器结束进程。

重启后请用户在**代码工作区**（`⌘2` / `Ctrl+2`）里看横幅是否还在。

## 5. 验证

1. **用户可见**：打开代码工作区，原来的「代码导航未就绪」横幅消失；双击一个 Java 方法能跳转；
   `⌘+单击`（Windows `Ctrl+单击`）能看实现/调用方；`⌥+单击`（Windows `Alt+单击`）能弹出调用链；
   `@Data` 类的 getter 调用能跳到字段。
2. **文件层**（你自己确认）：
   - `$DSH/profiles/$P/node_modules/@deepseek-ai/dsh-lsp` 与 `dsh-lsp-stdio` 存在；
   - `$DSH/profiles/$P/cordis.patch.yml` 里有 `id: lsp` / `id: lsp-stdio`（或 `lsp-stdio` 覆盖段），
     且 `command:` 指向 Node、`args[0]` 指向 `dsh-lsp-java.mjs`；
   - 索引已生成：`find ~/.dsh/lsp-data/dsh-lsp-java -maxdepth 2 -type f` 能看到
     `manifest.json` 与 `index.json.gz`；
   - **工作区里不应出现** `.project` / `.classpath` / `.settings` 或任何索引文件。
3. **设置**（装完顺手确认一次）：DSH →「设置」→「代码工作区」→「jar 源码扫描上限」，
   默认 **3000**（查依赖源码时最多扫多少个 `-sources.jar`）。本地仓库特别大、依赖源码排在很后面、
   双击依赖方法提示「该 jar 没有源码」时可以调大（上限 20000），代价只是每次查找慢一点。
4. **日志**（仍然不对时看这里）：
   - 插件侧：`~/.dsh/logs/dsh-ide-window.log`（路由失败、LSP 报错）；
   - 服务器侧 stderr（`dsh-lsp-stdio` 保留尾部）：`initialize root=… indexDir=…`、
     `indexed N Java files …` 或 `loaded index: N Java files …`、`Maven sources repository: …`。

## 6. 失败对照

| 现象 | 原因 | 处理 |
|---|---|---|
| `spawn … ENOENT` | `command` / `args[0]` 不是绝对路径，或 Node 路径写错 | 用第 1 步 `echo` 出来的真实路径重写 |
| `Cannot find module 'vscode-languageserver'` | 包的运行依赖没装（只拷了 `src/`） | 在包目录 `npm install --omit=dev` |
| 所有查询为空 | 索引没建起来，或工作区根不对 | 看 stderr 有没有 `indexed` / `loaded index`；确认工作区里确实有 `.java` |
| 外部依赖跳不进去 | 本地仓库缺 `*-sources.jar` | 配 `mavenRepo`，或对依赖执行 `mvn dependency:sources` |
| `LSP_FILE_OUTSIDE_WORKSPACE` | 从 jar 标签页发起查询 | 本设计只支持「工作区 → jar」单向，回工作区文件里查 |
| `-32802` / `no active JetBrains license` | 旧 IntelliJ 配置还在被引用 | 回到情况 B，删掉 IntelliJ 参数与 `intellij-server` 命令，重启 |
| `indexDir … inside the workspace` | `indexDir` 指到了工作区里 | 删掉这一项（用默认目录）或换成工作区外的绝对路径 |
| `LSP_UNAVAILABLE` | 管道包没装进这个 profile，或 patch 行没生效 | 核对 profile 名与第 2、3 步 |
| `ERR_PNPM_UNEXPECTED_STORE` | 用了系统 pnpm | 改用第 2 步的 DSH 自带 pnpm |
| pnpm 报 404 / 拿不到包 | 该 DSH 版本的管道包还没发布 | 换 `@latest` 重试，报告里说明 |
| Node 版本报错 | 低于 20 | 用 DSH 自带的 Node 24 |
| 重启后横幅还在 | 没有完全退出（只刷新了页面） | `⌘Q` / 托盘退出后重开，再点「重新检测」 |

## 7. 回滚与卸载

1. 从 `cordis.patch.yml` 删掉 `insert` 段或 `lsp-stdio` 覆盖段，完全重启 DSH；
2. 删服务器：`npm uninstall -g dsh-lsp-java`（装到用户目录的删 `rm -rf "$HOME/.local/lib/dsh-lsp"`）；
3. 删索引：`rm -rf ~/.dsh/lsp-data/dsh-lsp-java`；
4. 装了 `dsh-tool-lsp` 且不再需要，删掉它的 patch 条目并 `pnpm remove @deepseek-ai/dsh-tool-lsp`；
5. 旧机器上 `~/.dsh/lsp-bin/`（IntelliJ 服务器，解开约 1.2 GB）不再被引用，可以删——
   **删之前先告诉用户**；想回到 IntelliJ 就恢复 `cordis.patch.yml.bak-*` 备份并重装服务器。

## 8. 边界（务必遵守）

- 只写 `~/.dsh` 下的 `profiles/`、`lsp-data/`、`logs/`；用户的工作区只读。
- **绝不修改 DSH 应用本体**（`/Applications/DeepSeek Harness.app`、Windows 安装目录），
  也不要改用户业务仓库里的代码、不跑用户的构建。
- 不改用户的 `package.json` 版本号、不 `git commit`、不 `npm publish`、不 sudo 改系统与 npm 缓存。
- 不联网查资料也能装完（只有 `npm install` 和 `pnpm add` 会访问网络）。
- 装完把「做了什么、现在什么状态、还差用户做什么」三句话交代清楚。
