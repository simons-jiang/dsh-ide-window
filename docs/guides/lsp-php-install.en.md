# For an AI assistant: install the PHP language service (dsh-lsp-php) in DSH

> Install the read-only PHP language server `dsh-lsp-php` for DSH's `desktop` profile so `ctx.lsp` is available the next time DSH starts. It implements only definition, references, implementation, and hover in pure Node. **No PHP installation is needed**, nor `composer install`; its index stays outside the workspace.
>
> **Install only**: do not read DSH/plugin source or READMEs, browse the UI, enumerate services, run builds or tests, start the language server for protocol checks, or narrate each step — validation is the developer's job, and the user does not need to verify anything. Batch commands into as few calls as possible. Finish with three sentences: what you did, the current state, and what the user still needs to do.

## 0. Probe once and install the pipeline

`desktop` is the default; change it to `web` only when the user explicitly says they use the Web profile, and never enumerate profiles. `$DSH` is the data directory (macOS `~/.dsh`, Windows `%USERPROFILE%\.dsh`). `$NODE` is the absolute path of DSH's bundled Node (`$DSH/dsh-runtimes/dsh-primary-runtime/dependencies/node/bin/node`; on Windows it ends in `node.exe`; Node ≥ 20), and `$PNPM` is `pnpm/bin/pnpm.cjs` under the same runtime. `DSH_VERSION` must match the DSH build — never hard-code it: read `CFBundleShortVersionString` from Info.plist on macOS, or `ProductVersion` from the main executable on Windows. Only if a bundled path is missing, look for the real path under `$DSH/dsh-runtimes/*/dependencies/`; do not fall back to Node on PATH and do not use sudo. Use pnpm from PATH only if the bundled one is missing (otherwise `ERR_PNPM_UNEXPECTED_STORE`).

Inside `$DSH/profiles/$P`, align the two required LSP pipeline packages (if `@deepseek-ai/dsh-tool-lsp` is already installed in the profile, append it at the same version; otherwise do not add it. Only on a version 404, retry once with `@latest`):

```sh
"$NODE" "$PNPM" add --save-exact "@deepseek-ai/dsh-lsp@$DSH_VERSION" "@deepseek-ai/dsh-lsp-stdio@$DSH_VERSION"
```

## 1. Install and wire the server

```sh
npm install -g dsh-lsp-php --cache "$HOME/.npm-cache-dsh" --no-audit --no-fund --loglevel=error
test -f "$(npm root -g)/dsh-lsp-php/bin/dsh-lsp-php.mjs"
```

Only if the package is unavailable, use `npm install -g github:simons-jiang/dsh-lsp-php` instead. If a global install fails, do not use sudo: install into the user directory and update the entry path as well.

`$DSH/profiles/$P/cordis.patch.yml` is a top-level YAML array. When there is no `lsp` / `lsp-stdio` entry yet, insert the whole block at the front. When they already exist, **do not insert again** — just add the `php` entry under the existing `servers` and keep every other language:

```yaml
- insert:
    - id: lsp
      name: "@deepseek-ai/dsh-lsp"
    - id: lsp-stdio
      name: "@deepseek-ai/dsh-lsp-stdio"
      config:
        servers:
          php:
            command: <absolute node path>
            args: ["<global npm package directory>/dsh-lsp-php/bin/dsh-lsp-php.mjs", "--stdio"]
            extensionToLanguage: {".php": php, ".phtml": php}
```

`<global npm package directory>` is the output of `npm root -g`, not `npm prefix -g`; use spaces for YAML indentation. The index defaults to `$DSH/lsp-data/dsh-lsp-php`, so do not add `indexDir` or `maxDocumentBytes`.

## 2. Restart DSH

The config is read only when DSH starts. If this conversation itself runs in DSH, do not quit or kill it; **only tell the user to quit and reopen** (macOS `⌘Q`, Windows tray Quit). Do not ask the user to click "Check again", open settings, try a jump, or read logs — the user does not need to verify anything. Check the next section only if the user reports that it still does not work.

## 3. Failures only

Read only the last 30 lines of `~/.dsh/logs/dsh-ide-window.log`, never the whole file.

- `LSP_UNAVAILABLE` / `no LSP provider handles …`: check the profile, whether DSH was restarted, and whether `php` sits under `dsh-lsp-stdio.config.servers`.
- Wrong path: `command` must be the absolute DSH Node path; the entry lives under `npm root -g`.
- Framework classes do not resolve: the project needs `composer.json` and `vendor/composer/autoload_*.php`. The server only reads files through Composer autoload; it does not run PHP or `composer install`. Add `initializationOptions.composer: false` to disable vendor resolution.
- Read-only four operations: no completion, diagnostics, rename, or formatting; when dynamic dispatch cannot be inferred it returns nothing.

## 4. Boundaries and rollback

Write only under `$DSH` (`profiles/`, `lsp-data/`, `logs/`) and the npm prefix/cache; the user's workspace is read-only. Never modify the DSH application, business code, or versions; do not run user builds, `git commit`, `npm publish`, or sudo. Roll back only when the user explicitly asks: remove `servers.php`, restart DSH, then run `npm uninstall -g dsh-lsp-php`; the index at `$DSH/lsp-data/dsh-lsp-php` may be removed too.
