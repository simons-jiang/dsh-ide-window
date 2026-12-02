# 给 AI：在 DSH 里安装「{{LANGUAGE}}」语言服务

把这份引导交给任意 AI 助手（贴进 DSH 的对话也行）。它会在这台机器上完成「装服务器 → 接入 DSH → 重启 → 验证」。

## 0. 先探测（不要跳过）

1. 找到 DSH 的 profile 目录：`$DSH_HOME/profiles/`（默认 `~/.dsh/profiles`）。装有 `dsh-ide-window` 与 `@deepseek-ai/dsh-lsp-stdio` 的那个 profile 就是目标（看各 profile 的 `package.json`）。
2. 检查服务器是否已装：`{{PROBE}}`。
3. 备份配置：`cp <profile>/cordis.patch.yml <profile>/cordis.patch.yml.bak`。
4. 不要修改 DSH 本体（`/Applications/DeepSeek Harness.app` 只读）；写操作只落在 profile 目录和用户目录。

## 1. 安装服务器

```bash
{{INSTALL}}
```

装到用户目录即可，不要为了装它去写系统目录（装不了就换用户级方式）。

## 2. 接入 dsh-lsp-stdio

编辑 `<profile>/cordis.patch.yml`，在 `@deepseek-ai/dsh-lsp-stdio` 的 `config.servers` 下加入下面的条目（**已有其它服务器就并列加，不要覆盖**）：

```yaml
{{SERVER_YAML}}
```

规则：

- `command` 必须是绝对路径，或在 PATH 上能被找到；**Node 类服务器**请填 DSH 正在用的 node（先 `node -v`，要求 ≥ 22.22.2），`<npm 全局前缀>` 用 `npm prefix -g` 的结果；
- 一个扩展名只能归一个服务器，别和已有的 `servers.*` 重复（重复了 DSH 启动会报 `LSP_CONFLICT`）；
- 不要给 `extensionToLanguage` 加 `.java`——Java 由 `dsh-lsp-java` 负责；
- 改完确认 YAML 能解析（缩进用空格，不要 Tab）。

## 3. 重启 DSH

完全退出（⌘Q / 托盘退出）再打开——宿主配置只在启动时读取一次。

## 4. 验证

1. 打开一个 {{EXT_HINT}} 文件，双击一个方法/类型名：应跳转，横幅显示 `→ 文件:行`；
2. 设置 →「代码工作区」→「语言服务」：这一行应变成「已连接」；
3. 如果失败：看 `~/.dsh/logs/dsh-ide-window.log` 与 DSH 启动日志，常见原因是 `command` 路径不对、或者 YAML 冲突。

## 注意

{{NOTE}}

## 卸载（需要时）

把第 2 步加的条目删掉、重启 DSH，再执行：

```bash
{{REMOVE}}
```
