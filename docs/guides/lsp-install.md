# 给 AI：在 DSH 里安装「{{LANGUAGE}}」语言服务

> 在 DSH 的 `desktop` profile 里装好「{{LANGUAGE}}」语言服务，让 `ctx.lsp` 在下次启动 DSH 时可用。
>
> **只做安装**：不要读 DSH／插件源码或 README，不要浏览界面、列服务、跑构建或测试、启动语言服务器做协议验证，也不要逐步汇报——验收是开发者的事，用户不需要验证。命令尽量合并成一次执行；最后只用三句话交代：做了什么、现在状态、用户还需要做什么。

## 0. 一次探测并对齐管道

默认 `desktop`；只有用户明确说用 Web profile 才改成 `web`，不要枚举 profile。按平台设置：

- macOS：`DSH="$HOME/.dsh"; P=desktop`；`NODE="$DSH/dsh-runtimes/dsh-primary-runtime/dependencies/node/bin/node"`；`DSH_VERSION="$(defaults read "/Applications/DeepSeek Harness.app/Contents/Info.plist" CFBundleShortVersionString)"`
- Windows PowerShell：`$DSH="$env:USERPROFILE\.dsh"; $P='desktop'`；`$NODE="$DSH\dsh-runtimes\dsh-primary-runtime\dependencies\node\node.exe"`；`$DSH_VERSION=(Get-Item "$env:LOCALAPPDATA\Programs\DeepSeek Harness\DeepSeek Harness.exe").VersionInfo.ProductVersion`

Node 必须 ≥ 22.22.2，`$DSH_VERSION` 必须和 DSH 本体一致，不能写死。两端都设 `PNPM="$DSH/dsh-runtimes/dsh-primary-runtime/dependencies/pnpm/bin/pnpm.cjs"`（PowerShell 写 `$PNPM=...`），用 `"$NODE" "$PNPM"` 调用。自带 Node/pnpm 路径不存在时，才找 `$DSH/dsh-runtimes/*/dependencies/node/` 或 `.../pnpm/bin/` 的实际路径；不要退回 PATH 的 Node，也不要 sudo，否则报 `ERR_PNPM_UNEXPECTED_STORE`；自带 pnpm 缺失才用 PATH 的 pnpm。

进入 `$DSH/profiles/$P` 后对齐两个必需的 LSP 管道包：

```sh
"$NODE" "$PNPM" add --save-exact "@deepseek-ai/dsh-lsp@$DSH_VERSION" "@deepseek-ai/dsh-lsp-stdio@$DSH_VERSION"
```

若 profile 原本已装 `@deepseek-ai/dsh-tool-lsp`，把同版本的它也追加到这条命令末尾；没装就不要加。版本 404 才换 `@latest` 重试一次并说明；「declares no dsh.bundle」可忽略。

`$DSH/profiles/$P/cordis.patch.yml` 是顶层 YAML 数组。**没有 `lsp` / `lsp-stdio`** 时把下面插到最前；**已有就跳过，绝不重复 insert**：

```yaml
- insert:
    - id: lsp
      name: "@deepseek-ai/dsh-lsp"
    - id: lsp-stdio
      name: "@deepseek-ai/dsh-lsp-stdio"
      config:
        servers: {}
```

## 1. 安装服务器

```bash
{{INSTALL}}
```

原样执行，版本号别改成 `@latest`。若命令是 npm，可加 `--cache "$HOME/.npm-cache-dsh" --no-audit --no-fund --loglevel=error`；全局安装失败不要 sudo，改用户目录安装并把 `args[0]` 指向实际入口。装完确认入口路径存在（Node 类服务器的入口在 `npm root -g` 下，不是 `npm prefix -g`）。

## 2. 接入 dsh-lsp-stdio

把下面这段加到 `cordis.patch.yml` 中 `@deepseek-ai/dsh-lsp-stdio` 的 `config.servers` 下（已有其他服务器就并列加，不要覆盖）：

```yaml
{{SERVER_YAML}}
```

- `command` 用绝对路径或 PATH 可执行文件；Node 类服务器用上面的 `$NODE`。
- `<npm 全局包目录>` 是 `npm root -g` 的输出，不是 `npm prefix -g`。
- `initializationOptions` 出现就原样保留，不要省略。
- 不要给 `extensionToLanguage` 加 `.java`：Java 归 `dsh-lsp-java`。
- 一个扩展名只能归一个服务器，别重复已有的 `servers.*`，否则报 `LSP_CONFLICT`。缩进用空格，不要 Tab。

## 3. 重启 DSH

配置只在启动时读。若当前会话就在 DSH 里，不要退出或杀进程；只让用户完全退出重开（macOS `⌘Q`，Windows 托盘退出）。不要让用户点「重新检测」、开设置、试跳转或看日志；用户不需要验证。用户主动反馈仍不行，才看下一节。

## 4. 仅在失败时

先只读 `~/.dsh/logs/dsh-ide-window.log` 的最后 30 行，不要扫整份；服务器 stderr 尾部（如可见）也有 `initialized` / `indexed`。先确认文件确实是 `{{EXT_HINT}}`，且没有改错 profile 或 patch。

- `spawn … ENOENT` / `Cannot find module …`：`command` / `args[0]` 路径错了，核对 `npm root -g` 与 `npm prefix -g`。
- `Could not find a valid TypeScript installation`：TypeScript 装成 7.x，或缺 `initializationOptions.tsserver.path`。
- `LSP_CONFLICT`：扩展名重复。`LSP_UNAVAILABLE` / 重启后横幅还在：核对 profile、patch 是否生效。
- `ERR_PNPM_UNEXPECTED_STORE`：用了系统 pnpm。

## 语言说明

{{NOTE}}

## 卸载（需要时）

删掉 `servers` 里对应条目并重启 DSH，再执行 `{{REMOVE}}`。
