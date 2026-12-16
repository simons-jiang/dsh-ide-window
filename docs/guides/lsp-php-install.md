# 给 AI：在 DSH 里安装 PHP 语言服务（dsh-lsp-php）

> 在 DSH 的 `desktop` profile 里装好只读 PHP 语言服务器 `dsh-lsp-php`，让 `ctx.lsp` 在下次启动 DSH 时可用。它只做定义、引用、实现、悬停，纯 Node，**不需要安装 PHP**，也不需要 `composer install`，索引在工作区外。
>
> **只做安装**：不要读 DSH／插件源码或 README，不要浏览界面、列服务、跑构建或测试、启动语言服务器做协议验证，也不要逐步汇报——验收是开发者的事，用户不需要验证。命令尽量合并成一次执行；最后只用三句话交代：做了什么、现在状态、用户还需要做什么。

## 0. 一次探测并装管道

默认 `desktop`；只有用户明确说用 Web profile 才改 `web`，不要枚举。`$DSH` 是数据目录（macOS `~/.dsh`，Windows `%USERPROFILE%\.dsh`）；`$NODE` 是 DSH 自带 Node 的绝对路径（`$DSH/dsh-runtimes/dsh-primary-runtime/dependencies/node/bin/node`，Windows 以 `node.exe` 结尾，Node ≥ 20），`$PNPM` 是同运行时下的 `pnpm/bin/pnpm.cjs`。`DSH_VERSION` 必须和 DSH 本体一致，不能写死：macOS 读 Info.plist 的 `CFBundleShortVersionString`，Windows 读主程序 exe 的 `ProductVersion`。自带路径不存在时才找 `$DSH/dsh-runtimes/*/dependencies/` 下的实际路径；不要退回 PATH 的 Node，不要 sudo；自带 pnpm 缺失才用 PATH 的 pnpm（否则 `ERR_PNPM_UNEXPECTED_STORE`）。

进入 `$DSH/profiles/$P`，对齐两个必需的 LSP 管道包（已装 `@deepseek-ai/dsh-tool-lsp` 就同版本追加到这条命令，没装别加；404 才换 `@latest` 重试一次）：

```sh
"$NODE" "$PNPM" add --save-exact "@deepseek-ai/dsh-lsp@$DSH_VERSION" "@deepseek-ai/dsh-lsp-stdio@$DSH_VERSION"
```

## 1. 安装服务器并接入

```sh
npm install -g dsh-lsp-php --cache "$HOME/.npm-cache-dsh" --no-audit --no-fund --loglevel=error
test -f "$(npm root -g)/dsh-lsp-php/bin/dsh-lsp-php.mjs"
```

包不可用时才用 `npm install -g github:simons-jiang/dsh-lsp-php`；全局安装失败不要 sudo，改用户目录并同步改入口路径。

`$DSH/profiles/$P/cordis.patch.yml` 是顶层 YAML 数组。还没有 `lsp` / `lsp-stdio` 时把下面整块插到最前；已有就**不要重复 insert**，只把 `php` 条目加到已有 `servers` 下并保留其他语言：

```yaml
- insert:
    - id: lsp
      name: "@deepseek-ai/dsh-lsp"
    - id: lsp-stdio
      name: "@deepseek-ai/dsh-lsp-stdio"
      config:
        servers:
          php:
            command: <NODE 绝对路径>
            args: ["<npm 全局包目录>/dsh-lsp-php/bin/dsh-lsp-php.mjs", "--stdio"]
            extensionToLanguage: {".php": php, ".phtml": php}
```

`<npm 全局包目录>` 是 `npm root -g` 的输出，不是 `npm prefix -g`；缩进用空格。索引默认在 `$DSH/lsp-data/dsh-lsp-php`，无需写 `indexDir` 或 `maxDocumentBytes`。

## 2. 重启 DSH

配置只在启动时读。若当前会话就在 DSH 里，不要退出或杀进程；只让用户完全退出重开（macOS `⌘Q`，Windows 托盘退出）。不要让用户点「重新检测」、开设置、试跳转或看日志；用户不需要验证。用户主动反馈仍不行，才看下一节。

## 3. 仅在失败时

先只读 `~/.dsh/logs/dsh-ide-window.log` 的最后 30 行，不要扫整份。

- `LSP_UNAVAILABLE` / `no LSP provider handles …`：核对 profile、是否重启、`php` 是否在 `dsh-lsp-stdio.config.servers` 下。
- 路径错：`command` 给 DSH 的 Node 绝对路径；入口看 `npm root -g`。
- 框架类跳不过去：项目要有 `composer.json` 和 `vendor/composer/autoload_*.php`；服务器只按 autoload 读文件，不执行 PHP、不跑 `composer install`。`initializationOptions.composer: false` 可关掉 vendor 解析。
- 只读四操作：无补全、诊断、重命名、格式化；动态调用推断不出来时返回空。

## 4. 边界与回滚

只写 `$DSH` 下的 `profiles/`、`lsp-data/`、`logs/` 和 npm 前缀/缓存；用户工作区只读，不改 DSH 应用、业务代码或版本号，不跑用户构建、不 `git commit`、不 `npm publish`、不 sudo。只有用户明确要求时才回滚：删 `servers.php`，重启 DSH，再 `npm uninstall -g dsh-lsp-php`；索引可删 `$DSH/lsp-data/dsh-lsp-php`。
