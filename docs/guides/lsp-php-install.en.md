# For an AI assistant: install the PHP language service (dsh-lsp-php) in DSH

Hand this guide to any AI assistant. It installs the server, wires it into DSH, restarts DSH and verifies it.

`dsh-lsp-php` is a **read-only** PHP language server. It implements exactly the four operations DSH needs:
definition, references, implementation and hover. It is pure Node: **no PHP runtime and no
`composer install` are required**, and its index always lives outside the workspace.

## 0. Probe first (do not skip)

1. Find the DSH profile directory: `$DSH_HOME/profiles/` (default `~/.dsh/profiles`). The target is the
   profile that contains **`dsh-ide-window`** (look at each profile's `package.json`).
2. Record two paths:
   - **node**: the absolute path of the Node DSH is using
     (`~/.dsh/dsh-runtimes/*/dependencies/node/bin/node`);
   - **npm global package directory**: output of `npm root -g` (commonly
     `/opt/homebrew/lib/node_modules` on macOS and `%APPDATA%\npm\node_modules` on Windows).
     It is not `npm prefix -g`.
3. Check whether it is already installed: `npm ls -g dsh-lsp-php --depth=0`.
4. Back up the config: `cp <profile>/cordis.patch.yml <profile>/cordis.patch.yml.bak`.
5. Never modify the DSH application bundle (`/Applications/DeepSeek Harness.app` is read-only).

> **Align the pipeline packages first**: `@deepseek-ai/dsh-lsp` and `@deepseek-ai/dsh-lsp-stdio` must match the
> running DSH version (`node -p "require('<profile>/node_modules/@deepseek-ai/dsh-lsp/package.json').version"`).
> A DSH upgrade does not upgrade them; when they are missing or differ, align them with step 1 of the language
> service install guide before going on.

## 1. Install the server

```bash
npm install -g dsh-lsp-php
```

You can also install straight from GitHub (equivalent to the npm package; useful offline
or to track the repository's main branch):

```bash
npm install -g github:simons-jiang/dsh-lsp-php
```

Confirm the entry point exists:

```bash
ls "$(npm root -g)/dsh-lsp-php/bin/dsh-lsp-php.mjs"
```

- Node >= 20; the package bundles the PHP syntax wasm (about 1 MB) and never runs PHP or writes project files;
- Install under the user directory; do not write to system directories.

## 2. Wire it into dsh-lsp-stdio

Edit `<profile>/cordis.patch.yml` and add the following under
`@deepseek-ai/dsh-lsp-stdio` -> `config.servers` (**add it beside existing servers, never replace them**):

```yaml
php:
  command: <node>
  args: ['<npm global package dir>/dsh-lsp-php/bin/dsh-lsp-php.mjs', '--stdio']
  extensionToLanguage:
    '.php': php
    '.phtml': php
```

Rules:

- `command` is the absolute node path recorded in step 0;
- the entry point lives under `npm root -g`, not `npm prefix -g`;
- one extension may belong to only one server; do not declare `.php` twice;
- the index directory is optional: it defaults to `<DSH_HOME>/lsp-data/dsh-lsp-php`. To change it, add
  `initializationOptions.indexDir` (an absolute path outside the workspace);
- `maxDocumentBytes` is unnecessary; the host default of 4 MB is enough.

## 3. Preflight before restarting (do not skip)

The host reads configuration only at startup, so start the server once with the `command` and `args`
from step 2:

```bash
body='{"jsonrpc":"2.0","id":1,"method":"initialize","params":{"capabilities":{}}}'
printf 'Content-Length: %s\r\n\r\n%s' "$(printf %s "$body" | wc -c | tr -d ' ')" "$body" | <node> <entry file> --stdio
```

It is wired correctly only when stdout contains a `"capabilities"` response. The PHP server should return:

- `definitionProvider` / `referencesProvider` / `implementationProvider` / `hoverProvider` all `true`;
- `textDocumentSync.openClose` `true`;
- `positionEncoding` `utf-16`.

Press Ctrl+C after the response; failures are reported on stderr.

## 4. Restart DSH

Quit DSH completely (Cmd+Q / tray exit) and start it again. Host configuration is read only at startup.

## 5. Verify

1. Open a `.php` file and double-click a class or method name: it should jump and the banner should show `-> file:line`;
2. Cmd+click (Ctrl+click on Windows) a method or type: the usage popup should list "implementations"
   and "callers"; interface methods list implementing classes, and callers carry code snippets;
3. The first query builds the index: tens of milliseconds for a small project, about one second for 3000 files.
   Later queries use incremental refresh;
4. The index lives in `~/.dsh/lsp-data/dsh-lsp-php/<workspaceId>/` (`index.json.gz` plus `manifest.json`).
   **No file is created inside the project**;
5. Settings -> "Code workspace" -> "Language services": the row should show "connected" after the first
   successful jump.

## 6. Troubleshooting

- The server logs to stderr only; DSH appends the tail to query errors;
- A wrong `command`, a missing restart or a malformed profile all look like "no definition found" or
  `LSP_UNAVAILABLE - no LSP provider handles ...`;
- Framework classes do not resolve: make sure the project has `composer.json` and
  `vendor/composer/autoload_*.php`. The server reads those files; it does not execute PHP and never runs
  `composer install` itself;
- To disable vendor resolution: `initializationOptions.composer: false`;
- Read-only by design: no completion, diagnostics, rename or formatting. When dynamic dispatch cannot be
  inferred the server returns nothing instead of guessing a same-named method.

## 7. Uninstall

1. Remove the `php` entry from `cordis.patch.yml`;
2. Restart DSH;
3. `npm uninstall -g dsh-lsp-php`;
4. Optional: `rm -rf ~/.dsh/lsp-data/dsh-lsp-php`.
