# Code-navigation install guide (for an AI assistant)

> **This file is written for an AI assistant, not for the end user.** The user will paste the whole
> thing to you and ask you to set up **code navigation** in DSH (DeepSeek Harness) on their machine.
> The Java language server is [`dsh-lsp-java`](https://www.npmjs.com/package/dsh-lsp-java): a read-only
> npm package (about 600 KB) that indexes with tree-sitter and keeps the index **outside the workspace**.
> It needs no account and no multi-hundred-MB IDE download. The user does not need to know the
> commands: you run them and explain in one sentence. Go step by step.
>
> Target state: DSH's `ctx.lsp` is mounted, the code workspace's "code navigation is not ready" banner
> is gone, double-clicking a method jumps to it, and `⌥+click` shows the call chain.

## 0. Look at the machine first (do not skip)

Run the following per platform and **state the results in one line in your reply** before touching anything:

| What to find out | macOS | Windows |
|---|---|---|
| OS and architecture | `uname -sm` (`Darwin arm64` / `Darwin x86_64`) | `$env:PROCESSOR_ARCHITECTURE` (`ARM64` / `AMD64`) |
| DSH version | `defaults read "/Applications/DeepSeek Harness.app/Contents/Info.plist" CFBundleShortVersionString` | `(Get-Item "$env:LOCALAPPDATA\Programs\DeepSeek Harness\DeepSeek Harness.exe").VersionInfo.ProductVersion` |
| Profile name | `desktop` by default; run `ls ~/.dsh/profiles` to see whether `web` etc. exist | `dir %USERPROFILE%\.dsh\profiles` |
| Pipeline packages installed? | `ls ~/.dsh/profiles/<profile>/node_modules/@deepseek-ai` | same |
| Server already installed? | `npm ls -g --depth=0 dsh-lsp-java` + `npm root -g` | same |
| Node shipped with DSH | `~/.dsh/dsh-runtimes/dsh-primary-runtime/dependencies/node/bin/node -v` | `...\dependencies\node\node.exe -v` |

- **Profile name**: the profile the user normally opens is `desktop` (the DSH desktop app); it is
  `web` only if they explicitly use a Web profile. Ask if unsure.
- **The version number is the pipeline package version**: something like `0.2.2-rc.5`. It **must match
  the DSH build**; hard-coding it breaks on the next upgrade.
- Below, `$DSH` means `~/.dsh` (`%USERPROFILE%\.dsh` on Windows), `$P` is the profile name, and
  `$DSH_VERSION` is the version read in step 0 (for example `0.2.2-rc.5`).
- `dsh-lsp-java` only requires Node >= 20; DSH ships 24.x, so use that and do not depend on PATH.

## 1. Install the server (`dsh-lsp-java`, one npm package)

```sh
# macOS
npm install -g dsh-lsp-java@latest
SERVER="$(npm root -g)/dsh-lsp-java/bin/dsh-lsp-java.mjs"
echo "$SERVER"; ls -l "$SERVER"        # this file must exist
```

```powershell
# Windows (PowerShell)
npm install -g dsh-lsp-java@latest
$SERVER = (npm root -g) + "\dsh-lsp-java\bin\dsh-lsp-java.mjs"
$SERVER; Test-Path $SERVER
```

- **If the global install fails, do not sudo the npm cache** (`EACCES` / `EPERM`, usually because the
  cache has files owned by root). Install into the user directory instead and point `SERVER` at
  `node_modules`:

```sh
npm install --prefix "$HOME/.local/lib/dsh-lsp" --cache "$HOME/.npm-cache-dsh" dsh-lsp-java@latest
SERVER="$HOME/.local/lib/dsh-lsp/node_modules/dsh-lsp-java/bin/dsh-lsp-java.mjs"
```

- If the machine already has a source checkout you may use that path
  (`SERVER=/path/to/dsh-lsp-java/bin/dsh-lsp-java.mjs`), but you **must install its dependencies first**:
  `npm install --omit=dev` (or `pnpm install --prod`). Copying only `src/` fails with
  `Cannot find module 'vscode-languageserver'`.
- Record the version (state it in the report): `npm ls -g --depth=0 dsh-lsp-java`.

The `command` Node must also be an **absolute path**; prefer the one shipped with DSH (the GUI's PATH is
often only `/usr/bin:/bin`):

| macOS | `$DSH/dsh-runtimes/dsh-primary-runtime/dependencies/node/bin/node` |
|---|---|
| Windows | `%USERPROFILE%\.dsh\dsh-runtimes\dsh-primary-runtime\dependencies\node\node.exe` |

Run `<NODE> -v` once to confirm >= 20; if the path does not exist, find the real one with
`ls ~/.dsh/dsh-runtimes/*/dependencies/node/` rather than falling back to a system `node` that may not exist.

## 2. Install the pipeline packages (the LSP pipeline, not the server itself)

The pipeline is two npm packages published by DSH itself; their versions **follow the DSH version**:

```sh
# macOS
cd ~/.dsh/profiles/$P
pnpm add "@deepseek-ai/dsh-lsp@$DSH_VERSION" "@deepseek-ai/dsh-lsp-stdio@$DSH_VERSION"
```

```powershell
# Windows (PowerShell, run inside the profile directory)
cd "$env:USERPROFILE\.dsh\profiles\$P"
pnpm add "@deepseek-ai/dsh-lsp@$DSH_VERSION" "@deepseek-ai/dsh-lsp-stdio@$DSH_VERSION"
```

- **Use DSH's own pnpm**, otherwise a store version mismatch reports `ERR_PNPM_UNEXPECTED_STORE`:
  - macOS: `~/.dsh/dsh-runtimes/dsh-primary-runtime/dependencies/node/bin/node` + `.../pnpm/bin/pnpm.cjs`
  - Windows: `~/.dsh/dsh-runtimes/dsh-primary-runtime/dependencies/node/node.exe` + `...\pnpm\bin\pnpm.cjs`
  - If the bundled one is missing, use `pnpm` from PATH; if neither exists, `npm i -g pnpm` (user directory, no sudo).
- **If it will not install** (that version is not published yet): retry with `@latest` and say so in the report.
- The install prints "declares no dsh.bundle" — **that is normal**; pipeline packages are mounted by the
  `cordis.patch.yml` from step 3.
- If the user also wants the **agent to use the `lsp` tool** (definition/references/implementation/hover),
  install `@deepseek-ai/dsh-tool-lsp@$DSH_VERSION` as well and add it as an `insert` entry in the step-3 patch;
  skip it when the code workspace is the only caller.

## 3. Edit the profile's `cordis.patch.yml`

The file is `$DSH/profiles/$P/cordis.patch.yml`; **it is a top-level YAML array**.

### Case A: the profile has no `lsp` / `lsp-stdio` yet

Insert the block below **at the very top** (create the file if it does not exist) and replace `<…>` with the
real absolute paths found in step 1:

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
            command: <absolute NODE path>
            extensionToLanguage:
              ".java": java
            args:
              - <absolute SERVER path>
              - --stdio
            initializationOptions:
              indexDir: <$DSH>/lsp-data/dsh-lsp-java
              mavenRepo: <$HOME>/.m2/repository
            maxDocumentBytes: 4000000
```

### Case B: the profile already mounts `lsp-stdio` (left over from wiring a language service before)

**Do not insert again**; override `servers.java` by id:

```yaml
- id: lsp-stdio
  config:
    servers:
      java:
        command: <absolute NODE path>
        extensionToLanguage:
          ".java": java
        args:
          - <absolute SERVER path>
          - --stdio
        initializationOptions:
          indexDir: <$DSH>/lsp-data/dsh-lsp-java
        maxDocumentBytes: 4000000
```

Delete **all** old launch flags (`--eula=…`, `--system-path=…`, `--data-sharing=…`, `--log-level=…` and the
like) and any `command:` pointing at the old server; keep only the block above — leaving them makes the
server fail to start. Keep other language entries under `servers` untouched.

### Path rules

- `command` and `args[0]` must be **absolute paths**: DSH spawns directly, without a shell, so `~` and
  environment variables are not expanded.
- `indexDir` is optional; it defaults to `${DSH_HOME:-~/.dsh}/lsp-data/dsh-lsp-java`. When present it must be
  absolute and **must not be inside the workspace** (the server refuses, falls back to the default, and warns
  on stderr).
- `mavenRepo` is optional (it reads `<localRepository>` from `~/.m2/settings.xml`, then
  `~/.m2/repository`); set it only when the repository lives elsewhere. Jumping into external dependencies
  depends on `*-sources.jar`.
- `maxDocumentBytes: 4000000` is `dsh-lsp-stdio`'s per-file limit; the server itself only parses files up to 2 MB.
- Indentation is 4 spaces per level; nothing else may consume the `- insert:` item. On Windows forward
  slashes are safest (`C:/Users/<you>/.dsh/...`); quote values that contain spaces.

## 4. Restart DSH (a full quit)

The profile patch is read **when the process starts**; closing the window or refreshing the page does not count:

- macOS: `⌘Q` or the "Quit DeepSeek Harness" menu item;
- Windows: right-click the tray icon → Quit, or end the process in Task Manager.

After the restart, ask the user to check whether the banner is gone in the **code workspace** (`⌘2` / `Ctrl+2`).

## 5. Verify

1. **User-visible**: open the code workspace; the old "code navigation is not ready" banner is gone.
   Double-clicking a Java method jumps to it; `⌘+click` (Windows `Ctrl+click`) shows implementations/callers;
   `⌥+click` (Windows `Alt+click`) opens the call chain; a getter on an `@Data` class jumps to its field.
2. **File level** (confirm yourself):
   - `$DSH/profiles/$P/node_modules/@deepseek-ai/dsh-lsp` and `dsh-lsp-stdio` exist;
   - `$DSH/profiles/$P/cordis.patch.yml` contains `id: lsp` / `id: lsp-stdio` (or the `lsp-stdio` override),
     with `command:` pointing at Node and `args[0]` at `dsh-lsp-java.mjs`;
   - the index was created: `find ~/.dsh/lsp-data/dsh-lsp-java -maxdepth 2 -type f` shows `manifest.json`
     and `index.json.gz`;
   - **the workspace must not contain** `.project` / `.classpath` / `.settings` or any index files.
3. **Settings** (confirm once after installing): DSH → Settings → "Code workspace" → "Jar source scan limit",
   default **3000** (how many `-sources.jar` files one lookup may scan). When the local repository is very
   large and a dependency's sources sit far down the list, double-clicking a dependency method says "this jar
   has no sources"; raise the limit (max 20000) at the cost of a slightly slower lookup.
4. **Logs** (when it is still wrong):
   - plugin side: `~/.dsh/logs/dsh-ide-window.log` (route failures, LSP errors);
   - server stderr (kept by `dsh-lsp-stdio`): `initialize root=… indexDir=…`, `indexed N Java files …` or
     `loaded index: N Java files …`, `Maven sources repository: …`.

## 6. Failure table

| Symptom | Cause | Fix |
|---|---|---|
| `spawn … ENOENT` | `command` / `args[0]` is not an absolute path, or the Node path is wrong | rewrite with the real path printed in step 1 |
| `Cannot find module 'vscode-languageserver'` | the package's runtime dependencies are missing (only `src/` was copied) | `npm install --omit=dev` inside the package directory |
| Every query comes back empty | the index was not built, or the workspace root is wrong | look for `indexed` / `loaded index` on stderr; confirm the workspace really has `.java` files |
| External dependencies do not resolve | the local repository lacks `*-sources.jar` | configure `mavenRepo`, or run `mvn dependency:sources` on the dependency |
| `LSP_FILE_OUTSIDE_WORKSPACE` | the query started from a jar tab | this design only supports "workspace → jar"; query from a workspace file |
| `indexDir … inside the workspace` | `indexDir` points inside the workspace | drop the setting (use the default) or point it outside |
| `LSP_UNAVAILABLE` | the pipeline packages are not installed in this profile, or the patch line did not take effect | check the profile name and steps 2–3 |
| `ERR_PNPM_UNEXPECTED_STORE` | the system pnpm was used | use DSH's bundled pnpm from step 2 |
| pnpm reports 404 / cannot fetch the package | that DSH version's pipeline packages are not published yet | retry with `@latest` and say so in the report |
| Node version error | older than 20 | use the Node 24 shipped with DSH |
| The banner is still there after a restart | the app was not fully quit (only the page was refreshed) | `⌘Q` / tray Quit, reopen, then click "Check again" |

## 7. Roll back and uninstall

1. Remove the `insert` block or the `lsp-stdio` override from `cordis.patch.yml` and fully restart DSH;
2. Remove the server: `npm uninstall -g dsh-lsp-java` (for a user-directory install, `rm -rf "$HOME/.local/lib/dsh-lsp"`);
3. Remove the index: `rm -rf ~/.dsh/lsp-data/dsh-lsp-java`;
4. If `dsh-tool-lsp` was installed and is no longer needed, delete its patch entry and
   `pnpm remove @deepseek-ai/dsh-tool-lsp`;
5. `~/.dsh/lsp-bin/` left by the old approach (if present) is no longer referenced and can be deleted —
   **tell the user before deleting**; to return to the old approach, restore a `cordis.patch.yml.bak-*` backup.

## 8. Boundaries (must be respected)

- Write only under `~/.dsh`: `profiles/`, `lsp-data/`, `logs/`. The user's workspace is read-only.
- **Never modify the DSH application itself** (`/Applications/DeepSeek Harness.app`, the Windows install
  directory), and do not touch the user's business repositories or run their builds.
- Do not bump the user's `package.json` versions, do not `git commit`, do not `npm publish`, do not sudo the
  system or the npm cache.
- The install works offline apart from `npm install` and `pnpm add`, which do need the network.
- When done, state three things: what you did, the current state, and what the user still needs to do.
