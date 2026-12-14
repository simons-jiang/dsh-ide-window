# 给 AI：在 DSH 里安装 PHP 语言服务（dsh-lsp-php）

把这份引导交给任意 AI 助手。它会在本机完成「装服务器 → 接入 DSH → 重启 → 验证」。

`dsh-lsp-php` 是**只读** PHP 语言服务器，只实现 DSH 需要的四个操作：定义、引用、实现、悬停。
纯 Node 实现：**不需要安装 PHP，也不需要 `composer install`**；索引全部落在工作区之外。

## 0. 先探测（不要跳过）

1. 找到 DSH 的 profile 目录：`$DSH_HOME/profiles/`（默认 `~/.dsh/profiles`），**装着
   `dsh-ide-window` 的那个**就是目标（看各 profile 的 `package.json`）。
2. 记下两个路径：
   - **node**：DSH 正在用的 node 绝对路径（`~/.dsh/dsh-runtimes/*/dependencies/node/bin/node`）；
   - **npm 全局包目录**：`npm root -g` 的输出（macOS 常见 `/opt/homebrew/lib/node_modules`，
     Windows 常见 `%APPDATA%\npm\node_modules`）。不是 `npm prefix -g`。
3. 检查是否已装：`npm ls -g dsh-lsp-php --depth=0`。
4. 备份配置：`cp <profile>/cordis.patch.yml <profile>/cordis.patch.yml.bak`。
5. 不要修改 DSH 本体（`/Applications/DeepSeek Harness.app` 只读）。

> **先对齐管道包**：`@deepseek-ai/dsh-lsp` 与 `@deepseek-ai/dsh-lsp-stdio` 必须与运行中的 DSH 同版本
> （`node -p "require('<profile>/node_modules/@deepseek-ai/dsh-lsp/package.json').version"`）。DSH 升级
> 不会带着它们升；不一致或缺失时，先按「语言服务安装引导」第 1 步对齐，再往下做。

## 1. 安装服务器

```bash
npm install -g dsh-lsp-php
```

也可以直接从 GitHub 装（与 npm 包等价；离线或想跟仓库主线时用）：

```bash
npm install -g github:simons-jiang/dsh-lsp-php
```

确认入口存在：

```bash
ls "$(npm root -g)/dsh-lsp-php/bin/dsh-lsp-php.mjs"
```

- Node ≥ 20；包里自带 PHP 语法 wasm（约 1 MB），不跑 PHP、不读写项目文件；
- 装到用户目录即可，不要写系统目录。

## 2. 接入 dsh-lsp-stdio

编辑 `<profile>/cordis.patch.yml`，在 `@deepseek-ai/dsh-lsp-stdio` 的
`config.servers` 下加入（**已有其它服务器就并列加，不要覆盖**）：

```yaml
php:
  command: <node>
  args: ['<npm 全局包目录>/dsh-lsp-php/bin/dsh-lsp-php.mjs', '--stdio']
  extensionToLanguage:
    '.php': php
    '.phtml': php
```

规则：

- `command` 写第 0 步记下的 node 绝对路径；
- `args` 里的入口在 `npm root -g` 下，不是 `npm prefix -g`；
- 一个扩展名只能归一个服务器，不要重复声明 `.php`；
- 索引目录可选：默认 `<DSH_HOME>/lsp-data/dsh-lsp-php`，要改就加
  `initializationOptions.indexDir`（必须是绝对路径，且不能放在工作区内）；
- 不需要 `maxDocumentBytes`，宿主默认 4 MB 足够。

## 3. 先自测再重启（不要跳过）

宿主只在启动时读配置，所以先用第 2 步的 `command` + `args` 原地起一次服务器：

```bash
body='{"jsonrpc":"2.0","id":1,"method":"initialize","params":{"capabilities":{}}}'
printf 'Content-Length: %s\r\n\r\n%s' "$(printf %s "$body" | wc -c | tr -d ' ')" "$body" | <node> <入口文件> --stdio
```

stdout 里出现带 `"capabilities"` 的响应才算接对。PHP 服务器应返回：

- `definitionProvider` / `referencesProvider` / `implementationProvider` / `hoverProvider` 都是 `true`；
- `textDocumentSync.openClose` 是 `true`；
- `positionEncoding` 是 `utf-16`。

看到响应后 Ctrl+C 即可；失败信息在 stderr。

## 4. 重启 DSH

完全退出（⌘Q / 托盘退出）再打开——宿主配置只在启动时读取一次。

## 5. 验证

1. 打开一个 `.php` 文件，双击类名 / 方法名：应跳转，横幅显示 `→ 文件:行`；
2. `⌘+单击`（Windows `Ctrl+单击`）方法/类型：应弹出用法层，含「实现」与「调用方」；
   接口方法会列出实现类，调用方带代码片段；
3. 第一次查询会建索引：小项目几十毫秒，3000 个文件约 1 秒；之后是增量刷新；
4. 索引在 `~/.dsh/lsp-data/dsh-lsp-php/<workspaceId>/`（`index.json.gz` + `manifest.json`），
   **项目里不会生成任何文件**；
5. 设置 →「代码工作区」→「语言服务」：这一行应变成「已连接」（先成功跳一次再回来看）。

## 6. 排查

- 服务器日志只写 stderr，DSH 会把尾部附在查询错误里；
- `command` 路径不对 / 没重启 / profile 改错，都会表现为「未找到定义」或
  `LSP_UNAVAILABLE — no LSP provider handles …`；
- 框架类跳不过去：确认项目有 `composer.json` 和 `vendor/composer/autoload_*.php`；
  服务器只按 autoload 规则读文件，不执行 PHP，也不会自己跑 `composer install`；
- 想关掉 vendor 解析：`initializationOptions.composer: false`；
- 只读四操作，没有补全、诊断、重命名、格式化；动态调用推断不出来时返回空，不猜同名。

## 7. 卸载

1. 删除 `cordis.patch.yml` 里的 `php` 条目；
2. 重启 DSH；
3. `npm uninstall -g dsh-lsp-php`；
4. 可选：`rm -rf ~/.dsh/lsp-data/dsh-lsp-php`。
