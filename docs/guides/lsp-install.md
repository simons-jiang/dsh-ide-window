# 给 AI：在 DSH 里安装「{{LANGUAGE}}」语言服务

把这份引导交给任意 AI 助手（贴进 DSH 的对话也行）。它会在这台机器上完成「装服务器 → 接入 DSH → 重启 → 验证」。

## 0. 先探测（不要跳过）

1. 找到 DSH 的 profile 目录：`$DSH_HOME/profiles/`（默认 `~/.dsh/profiles`）。装有 `dsh-ide-window` 与 `@deepseek-ai/dsh-lsp-stdio` 的那个 profile 就是目标（看各 profile 的 `package.json`）。
2. 记下第 2 步要用的两个路径：
   - **node**：DSH 正在用的 node 绝对路径（`node -v` 确认 ≥ 22.22.2；DSH 自带运行时在 `~/.dsh/dsh-runtimes/*/dependencies/node/bin/node`）；
   - **npm 全局包目录**：`npm root -g` 的输出（macOS 常见 `/opt/homebrew/lib/node_modules` 或 `/usr/local/lib/node_modules`，Windows 常见 `%APPDATA%\npm\node_modules`）。注意**不是** `npm prefix -g`——那是它的上一级目录。
3. 检查服务器是否已装：`{{PROBE}}`。
4. 备份配置：`cp <profile>/cordis.patch.yml <profile>/cordis.patch.yml.bak`。
5. 不要修改 DSH 本体（`/Applications/DeepSeek Harness.app` 只读）；写操作只落在 profile 目录和用户目录。

## 1. 安装服务器

```bash
{{INSTALL}}
```

装到用户目录即可，不要为了装它去写系统目录（装不了就换用户级方式）。

- **版本号照抄，别改成 `@latest`**：npm 上的 `latest` 不一定和服务器兼容。典型是 `typescript`：7.x 是原生（Go）版，包里没有 `lib/tsserver.js`，而 `typescript-language-server` 只认这个文件——装成 7.x 会直接启动失败（`Could not find a valid TypeScript installation`）。所以这里固定 `@6`。
- 装完 `ls` 一眼第 2 步 `args` 里的那个入口文件，确认路径存在：**全局 bin 在 `<npm prefix -g>/bin`，包目录在 `npm root -g`**，两者不是一回事，别混着拼。

## 2. 接入 dsh-lsp-stdio

编辑 `<profile>/cordis.patch.yml`，在 `@deepseek-ai/dsh-lsp-stdio` 的 `config.servers` 下加入下面的条目（**已有其它服务器就并列加，不要覆盖**）：

```yaml
{{SERVER_YAML}}
```

规则：

- `command` 必须是绝对路径，或在 PATH 上能被找到；**Node 类服务器**填第 0 步记下的那台 node；
- `<npm 全局包目录>` 换成 `npm root -g` 的结果（**不是** `npm prefix -g`，用错会少一层，报 `Cannot find module`）；
- 片段里带了 `initializationOptions` 的**必须原样抄、不要省略**：那是服务器找依赖的路径。TypeScript 缺了 `tsserver.path` 就只会去工作区里找 `typescript`，在没有 ts 依赖的仓库（例如 Java 项目）里会启动失败；
- 一个扩展名只能归一个服务器，别和已有的 `servers.*` 重复（重复了 DSH 启动会报 `LSP_CONFLICT`）；
- 不要给 `extensionToLanguage` 加 `.java`——Java 由 `dsh-lsp-java` 负责；
- 改完确认 YAML 能解析（缩进用空格，不要 Tab）。

## 3. 先自测再重启（不要跳过）

宿主只在启动时读配置，所以**先**用第 2 步的 `command` + `args` 原地起一次服务器，发一个 JSON-RPC `initialize`，stdout 里出现带 `"capabilities"` 的响应才算接对了：

```bash
body='{"jsonrpc":"2.0","id":1,"method":"initialize","params":{"capabilities":{}}}'
printf 'Content-Length: %s\r\n\r\n%s' "$(printf %s "$body" | wc -c | tr -d ' ')" "$body" | <node> <入口文件> --stdio
```

（服务器会一直等后续消息，看到响应后 Ctrl+C 即可。Windows 上用 PowerShell 时长度按 `[Text.Encoding]::UTF8.GetByteCount($body)` 算，或者干脆写个几行的 node 脚本发这条消息。）

失败信号基本都在 stderr，先在终端里解决掉，比重启 DSH 再翻日志快得多：

- `Could not find a valid TypeScript installation` → `typescript` 版本不对（装到 7.x 了）或没写 `initializationOptions.tsserver.path`；
- `Cannot find module …` / `unknown option …` → `args` 里的路径或参数和已装的版本对不上（最常见是 `npm prefix -g` 少了一层 `lib/node_modules`）。

## 4. 重启 DSH

完全退出（⌘Q / 托盘退出）再打开——宿主配置只在启动时读取一次。

## 5. 验证

1. 打开一个 {{EXT_HINT}} 文件，双击一个方法/类型名：应跳转，横幅显示 `→ 文件:行`；
2. 设置 →「代码工作区」→「语言服务」：这一行应变成「已连接」（状态是「查询成功过」学来的，先跳一次再回来看）；
3. 如果失败：看 `~/.dsh/logs/dsh-ide-window.log` 与 DSH 启动日志，常见原因是 `command` 路径不对、`initializationOptions` 被删掉、或者 YAML 冲突。

## 注意

{{NOTE}}

## 卸载（需要时）

把第 2 步加的条目删掉、重启 DSH，再执行：

```bash
{{REMOVE}}
```
