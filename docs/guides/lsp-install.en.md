# For an AI assistant: install the "{{LANGUAGE}}" language service in DSH

> Install the "{{LANGUAGE}}" language service for DSH's `desktop` profile so `ctx.lsp` is available the next time DSH starts.
>
> **Install only**: do not read DSH/plugin source or READMEs, browse the UI, enumerate services, run builds or tests, start the language server for protocol checks, or narrate each step — validation is the developer's job, and the user does not need to verify anything. Batch commands into as few calls as possible. Finish with three sentences: what you did, the current state, and what the user still needs to do.

## 0. Probe once and align the pipeline

Use `desktop` by default; change it to `web` only when the user explicitly says they use the Web profile. Do not enumerate profiles. Set these for your platform:

- macOS: `DSH="$HOME/.dsh"; P=desktop`; `NODE="$DSH/dsh-runtimes/dsh-primary-runtime/dependencies/node/bin/node"`; `DSH_VERSION="$(defaults read "/Applications/DeepSeek Harness.app/Contents/Info.plist" CFBundleShortVersionString)"`
- Windows PowerShell: `$DSH="$env:USERPROFILE\.dsh"; $P='desktop'`; `$NODE="$DSH\dsh-runtimes\dsh-primary-runtime\dependencies\node\node.exe"`; `$DSH_VERSION=(Get-Item "$env:LOCALAPPDATA\Programs\DeepSeek Harness\DeepSeek Harness.exe").VersionInfo.ProductVersion`

Node must be ≥ 22.22.2, and `$DSH_VERSION` must match the DSH build — never hard-code it. On both platforms set `PNPM="$DSH/dsh-runtimes/dsh-primary-runtime/dependencies/pnpm/bin/pnpm.cjs"` (PowerShell: `$PNPM=...`) and invoke it as `"$NODE" "$PNPM"`. Only if the bundled Node/pnpm path is missing, look for the real path under `$DSH/dsh-runtimes/*/dependencies/node/` or `.../pnpm/bin/`; do not fall back to Node on PATH and never use sudo, or DSH reports `ERR_PNPM_UNEXPECTED_STORE`. Use pnpm from PATH only if the bundled one is missing.

Inside `$DSH/profiles/$P`, align the two required LSP pipeline packages:

```sh
"$NODE" "$PNPM" add --save-exact "@deepseek-ai/dsh-lsp@$DSH_VERSION" "@deepseek-ai/dsh-lsp-stdio@$DSH_VERSION"
```

If the profile already has `@deepseek-ai/dsh-tool-lsp`, append it at the same version to the same command; otherwise do not add it. Only on a version 404, retry once with `@latest` and state that in your summary. "declares no dsh.bundle" is a harmless notice.

`$DSH/profiles/$P/cordis.patch.yml` is a top-level YAML array. When **no `lsp` / `lsp-stdio` entry exists**, insert this block at the front; when they already exist, **skip it and never insert a duplicate**:

```yaml
- insert:
    - id: lsp
      name: "@deepseek-ai/dsh-lsp"
    - id: lsp-stdio
      name: "@deepseek-ai/dsh-lsp-stdio"
      config:
        servers: {}
```

## 1. Install the server

```bash
{{INSTALL}}
```

Run it as written; do not change a pinned version to `@latest`. If the command uses npm, add `--cache "$HOME/.npm-cache-dsh" --no-audit --no-fund --loglevel=error`. If a global install fails, do not use sudo: install into the user directory and point `args[0]` at the real entry file. After installing, confirm the entry path exists (Node-based servers keep their entry under `npm root -g`, not `npm prefix -g`).

## 2. Wire it into dsh-lsp-stdio

Add the block below under `config.servers` of `@deepseek-ai/dsh-lsp-stdio` in `cordis.patch.yml` (add it beside existing servers, do not overwrite them):

```yaml
{{SERVER_YAML}}
```

- `command` is an absolute path or an executable found on PATH; Node-based servers use `$NODE` from above.
- `<global npm package directory>` is the output of `npm root -g`, not `npm prefix -g`.
- Copy any `initializationOptions` verbatim and never omit it.
- Do not add `.java` to `extensionToLanguage`: Java is owned by `dsh-lsp-java`.
- One extension belongs to one server only; do not duplicate existing `servers.*` entries or DSH reports `LSP_CONFLICT`. Use spaces for YAML indentation, never tabs.

## 3. Restart DSH

The config is read only when DSH starts. If this conversation itself runs in DSH, do not quit or kill it; **only tell the user to quit and reopen** (macOS `⌘Q`, Windows tray Quit). Do not ask the user to click "Check again", open settings, try a jump, or read logs — the user does not need to verify anything. Check the next section only if the user reports that it still does not work.

## 4. Failures only

Read only the last 30 lines of `~/.dsh/logs/dsh-ide-window.log`, never the whole file; the tail of the server's stderr (when available) also shows `initialized` / `indexed`. First confirm the file really is `{{EXT_HINT}}` and the profile and patch are the intended ones.

- `spawn … ENOENT` / `Cannot find module …`: wrong `command` / `args[0]`; check `npm root -g` versus `npm prefix -g`.
- `Could not find a valid TypeScript installation`: TypeScript 7.x was installed or `initializationOptions.tsserver.path` is missing.
- `LSP_CONFLICT`: duplicate extension. `LSP_UNAVAILABLE` / the banner is still present after restart: check the profile and whether the patch took effect.
- `ERR_PNPM_UNEXPECTED_STORE`: a non-bundled pnpm was used.

## Language notes

{{NOTE}}

## Uninstall (when needed)

Remove the matching entry under `servers`, restart DSH, and run `{{REMOVE}}`.
