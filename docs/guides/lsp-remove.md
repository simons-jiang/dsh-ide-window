# 给 AI：从 DSH 卸载「{{LANGUAGE}}」语言服务

把这份引导交给任意 AI 助手（贴进 DSH 的对话也行）。只删「{{SERVER}}」这一份，其它语言服务保持不动。

## 0. 先探测

1. 找到 DSH 的 profile 目录：`$DSH_HOME/profiles/`（默认 `~/.dsh/profiles`），**装着 `dsh-ide-window` 的那个**就是目标（看各 profile 的 `package.json`）；
2. 备份配置：`cp <profile>/cordis.patch.yml <profile>/cordis.patch.yml.bak`；
3. 不要修改 DSH 本体。

## 1. 删配置

编辑 `<profile>/cordis.patch.yml`，删除 `@deepseek-ai/dsh-lsp-stdio` 的 `config.servers` 下的条目：`{{SERVER_ID}}`。

- 其它 `servers.*` 条目保持不动；
- 如果删完 `servers` 空了，整个 `dsh-lsp-stdio` 段可以保留（DSH 允许空表）。
- **管道包不要跟着删**：`@deepseek-ai/dsh-lsp` / `@deepseek-ai/dsh-lsp-stdio` 是 DSH 侧的公共件，留着不给任何语言服务加负担；只有在你想彻底清掉代码导航时才一并移除（并从 `cordis.patch.yml` 里删掉 `lsp` / `lsp-stdio` 两行）。

## 2. 重启 DSH

完全退出（⌘Q / 托盘退出）再打开。配置只在启动时读取。

## 3. 删除服务器本体（可选）

如果这台机器还有别的编辑器在用这个服务器，跳过这一步：

```bash
{{REMOVE}}
```

- 只删全局的那一份；项目里 `node_modules` 下的同名包不动。
- 有些包是别人的依赖（例如 `typescript` 常被其它工具当依赖），删之前先确认没有别的项目/编辑器在用全局这份——不放心就只删语言服务器、把 `typescript` 留着。

## 4. 验证

1. 设置 →「代码工作区」→「语言服务」：这一行显示「未配置」；
2. 在 {{EXT_HINT}} 文件里双击符号，会弹出安装引导（说明已经不再走这个服务器）；
3. 其它语言（例如 Java）的导航不受影响。
