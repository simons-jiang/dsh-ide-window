# Code-navigation install guide (for an AI assistant)

> Install the read-only Java language server `dsh-lsp-java` for DSH's `desktop` profile so `ctx.lsp` is available the next time DSH starts.
>
> **Install only**: do not read DSH/plugin source or READMEs, browse the UI, enumerate services, run builds or tests, start the language server for protocol checks, or narrate each step — validation is the developer's job, and the user does not need to verify anything. Batch commands into as few calls as possible. Finish with three sentences: what you did, the current state, and what the user still needs to do.

## 0. Probe and install in one pass

Pick the block for the current platform and **run it as a whole**. Always use the Node shipped with DSH and install into the user directory (no `npm -g`, no sudo):

macOS:

```sh
set -euo pipefail
DSH="$HOME/.dsh"; P=desktop
NODE="$DSH/dsh-runtimes/dsh-primary-runtime/dependencies/node/bin/node"
DSH_VERSION="$(defaults read "/Applications/DeepSeek Harness.app/Contents/Info.plist" CFBundleShortVersionString)"
LSP="$HOME/.local/lib/dsh-lsp"
SERVER="$LSP/node_modules/dsh-lsp-java/bin/dsh-lsp-java.mjs"
PNPM="$DSH/dsh-runtimes/dsh-primary-runtime/dependencies/pnpm/bin/pnpm.cjs"
uname -sm; "$NODE" -v; printf '%s\n' "$DSH_VERSION"
npm install --prefix "$LSP" --cache "$HOME/.npm-cache-dsh" --no-audit --no-fund --loglevel=error dsh-lsp-java@latest
test -x "$SERVER"
( cd "$DSH/profiles/$P" && "$NODE" "$PNPM" add --save-exact "@deepseek-ai/dsh-lsp@$DSH_VERSION" "@deepseek-ai/dsh-lsp-stdio@$DSH_VERSION" )
```

Windows (PowerShell):

```powershell
$ErrorActionPreference = 'Stop'
$DSH = "$env:USERPROFILE\.dsh"; $P = 'desktop'
$NODE = "$DSH\dsh-runtimes\dsh-primary-runtime\dependencies\node\node.exe"
$DSH_VERSION = (Get-Item "$env:LOCALAPPDATA\Programs\DeepSeek Harness\DeepSeek Harness.exe").VersionInfo.ProductVersion
$LSP = "$env:USERPROFILE\.local\lib\dsh-lsp"
$SERVER = "$LSP\node_modules\dsh-lsp-java\bin\dsh-lsp-java.mjs"
$PNPM = "$DSH\dsh-runtimes\dsh-primary-runtime\dependencies\pnpm\bin\pnpm.cjs"
$env:PROCESSOR_ARCHITECTURE; & $NODE -v; $DSH_VERSION
npm.cmd install --prefix $LSP --cache "$env:USERPROFILE\.npm-cache-dsh" --no-audit --no-fund --loglevel=error dsh-lsp-java@latest
if (-not (Test-Path $SERVER)) { throw "missing $SERVER" }
Set-Location "$DSH\profiles\$P"
& $NODE $PNPM add --save-exact "@deepseek-ai/dsh-lsp@$DSH_VERSION" "@deepseek-ai/dsh-lsp-stdio@$DSH_VERSION"
```

- `P` is `desktop` by default. Change it to `web` only when the user explicitly says they use the Web profile; do not enumerate profiles just to probe.
- `DSH_VERSION` must match the DSH build and must not be hard-coded; `dsh-lsp-java` requires Node ≥ 20. If the Node or bundled pnpm is missing, only then find the real path under `~/.dsh/dsh-runtimes/*/dependencies/node/` and `.../pnpm/bin/`. Do not fall back to Node on PATH and do not use sudo.
- Use the bundled pnpm; a store mismatch reports `ERR_PNPM_UNEXPECTED_STORE`. If the exact version returns 404, retry once with `@latest` and state that in your summary. "declares no dsh.bundle" is a harmless notice.
- This guide only needs `dsh-lsp` and `dsh-lsp-stdio`. If the profile already has `@deepseek-ai/dsh-tool-lsp`, append it to the same `pnpm add` command at the same version; do not install it otherwise.

## 1. Edit the profile's `cordis.patch.yml`

Read only `$DSH/profiles/$P/cordis.patch.yml`; it is a top-level YAML array.

- **No `lsp` / `lsp-stdio` yet**: insert this whole block at the front of the array:

```yaml
# Code navigation: dsh-lsp-java (read-only Java language server)
- insert:
    - id: lsp
      name: "@deepseek-ai/dsh-lsp"
    - id: lsp-stdio
      name: "@deepseek-ai/dsh-lsp-stdio"
      config:
        servers:
          java:
            command: <NODE>
            extensionToLanguage:
              ".java": java
            args:
              - <SERVER>
              - --stdio
```

- **`lsp` / `lsp-stdio` already exist** (inside an existing `insert`, or as a top-level `id: lsp-stdio` override): **do not insert again**. Replace only the existing `lsp-stdio` entry's `config.servers.java` with the same `java` block above and keep every other language unchanged. Delete all old Java launch flags (`--eula=…`, `--system-path=…`, `--data-sharing=…`, `--log-level=…` and the like) and any old `command:`.

`<NODE>` and `<SERVER>` must be absolute paths (no `~` or environment variables). Use forward slashes on Windows and quote values containing spaces. `indexDir`, `mavenRepo`, and `maxDocumentBytes` can all be omitted: the index defaults to `$DSH/lsp-data/dsh-lsp-java` (never point it inside the workspace), the Maven repository is auto-detected, and the per-file limit defaults to 4000000. Add `initializationOptions.mavenRepo` only when the Maven repository lives elsewhere.

## 2. Restart DSH

The config is read only when the process starts. If this conversation itself runs in DSH, do not quit or kill it — that would disconnect the conversation. **Only tell the user to quit and reopen**:

- macOS: `⌘Q` or the "Quit DeepSeek Harness" menu item;
- Windows: right-click the tray icon → Quit, or end the process in Task Manager.

Do not ask the user to click "Check again", open settings, try double-clicks, or read logs; the user does not need to verify anything. Check the next section only if the user reports that it still does not work.

## 3. Failures only

Read only the last 30 lines of `~/.dsh/logs/dsh-ide-window.log`, never the whole file. The tail of `dsh-lsp-stdio`'s stderr (when available) also shows `initialized root=…` and `indexed N Java files …` / `loaded index: …`.

- `spawn … ENOENT`: `command` / `args[0]` is not absolute or the path is wrong.
- `ERR_PNPM_UNEXPECTED_STORE`: a non-bundled pnpm was used.
- `LSP_UNAVAILABLE` / the banner is still present after restart: check the profile the user actually opens and the patch; without `indexed` / `loaded index`, confirm the workspace has `.java` files and `indexDir` is not inside it.

## 4. Boundaries and rollback

Write only under `$DSH` (`profiles/`, `lsp-data/`, `logs/`) and the user-directory npm prefix (`~/.local/lib/dsh-lsp`) and cache (`~/.npm-cache-dsh`); the user's workspace is read-only. Never modify the DSH application, business code, or versions; do not run user builds, `git commit`, `npm publish`, or sudo. Roll back only when the user explicitly asks: remove the relevant patch entries, server, and index, then fully quit and reopen DSH.
