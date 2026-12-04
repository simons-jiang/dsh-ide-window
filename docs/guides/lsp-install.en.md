# For an AI assistant: install the "{{LANGUAGE}}" language service in DSH

Hand this guide to any AI assistant (pasting it into a DSH conversation works too). It will do
"install the server → wire it into DSH → restart → verify" on this machine.

## 0. Probe first (do not skip)

1. Find the DSH profile directory: `$DSH_HOME/profiles/` (`~/.dsh/profiles` by default). The profile that has
   `dsh-ide-window` and `@deepseek-ai/dsh-lsp-stdio` installed is the target (look at each profile's `package.json`).
2. Note the two paths step 2 needs:
   - **node**: the absolute path of the Node DSH is using (`node -v` must be >= 22.22.2; the bundled runtime
     lives at `~/.dsh/dsh-runtimes/*/dependencies/node/bin/node`);
   - **global npm package directory**: the output of `npm root -g` (commonly
     `/opt/homebrew/lib/node_modules` or `/usr/local/lib/node_modules` on macOS, `%APPDATA%\npm\node_modules`
     on Windows). Note it is **not** `npm prefix -g` — that is its parent directory.
3. Check whether the server is already installed: `{{PROBE}}`.
4. Back up the configuration: `cp <profile>/cordis.patch.yml <profile>/cordis.patch.yml.bak`.
5. Do not modify the DSH application itself (`/Applications/DeepSeek Harness.app` is read-only); writes go only
   into the profile directory and the user directory.

## 1. Install the server

```bash
{{INSTALL}}
```

A user-directory install is fine; do not write to system directories to install it (if that fails, use a
user-level method).

- **Copy the version as written; do not change it to `@latest`**: npm's `latest` is not necessarily compatible
  with the server. The typical case is `typescript`: 7.x is the native (Go) build and does not contain
  `lib/tsserver.js`, which is the only entry `typescript-language-server` accepts — installing 7.x fails at
  startup (`Could not find a valid TypeScript installation`). That is why this guide pins `@6`.
- After installing, `ls` the entry file named in step 2's `args` and confirm it exists: **global binaries live in
  `<npm prefix -g>/bin`, package directories in `npm root -g`** — they are not the same thing, do not mix them.

## 2. Wire it into dsh-lsp-stdio

Edit `<profile>/cordis.patch.yml` and add the entry below under `config.servers` of
`@deepseek-ai/dsh-lsp-stdio` (**add it beside existing servers, do not overwrite them**):

```yaml
{{SERVER_YAML}}
```

Rules:

- `command` must be an absolute path, or findable on PATH; **Node-based servers** use the Node recorded in step 0;
- replace `<npm global package directory>` with the output of `npm root -g` (**not** `npm prefix -g`, which is one
  level short and reports `Cannot find module`);
- copy `initializationOptions` **verbatim and do not omit it**: that is where the server finds its dependencies.
  TypeScript without `tsserver.path` only looks for `typescript` inside the workspace and fails to start in a
  repository without a ts dependency (a Java project, for example);
- one extension may belong to only one server; do not duplicate entries already under `servers.*` (a duplicate
  makes DSH fail at startup with `LSP_CONFLICT`);
- do not add `.java` to `extensionToLanguage` — Java is owned by `dsh-lsp-java`;
- make sure the YAML still parses (spaces for indentation, no tabs).

## 3. Self-test before restarting (do not skip)

The Host reads the configuration at startup only, so **first** start the server once in place with the step-2
`command` + `args` and send it a JSON-RPC `initialize`; only a response containing `"capabilities"` on stdout
means the wiring is right:

```bash
body='{"jsonrpc":"2.0","id":1,"method":"initialize","params":{"capabilities":{}}}'
printf 'Content-Length: %s\r\n\r\n%s' "$(printf %s "$body" | wc -c | tr -d ' ')" "$body" | <node> <entry file> --stdio
```

(The server keeps waiting for further messages; press Ctrl+C once the response appears. In PowerShell compute the
length with `[Text.Encoding]::UTF8.GetByteCount($body)`, or just write a few-line Node script that sends this message.)

Failure signals are almost always on stderr; fix them in the terminal — much faster than restarting DSH and digging
through logs:

- `Could not find a valid TypeScript installation` → wrong `typescript` version (7.x installed) or
  `initializationOptions.tsserver.path` missing;
- `Cannot find module …` / `unknown option …` → a path or flag in `args` does not match the installed version
  (most often `npm prefix -g` is one `lib/node_modules` level short).

## 4. Restart DSH

Fully quit (`⌘Q` / tray Quit) and reopen — the Host configuration is read once at startup.

## 5. Verify

1. Open a {{EXT_HINT}} file and double-click a method or type name: it should jump, and the banner shows
   `→ file:line`;
2. Settings → "Code workspace" → "Language servers": this row should become "connected" (the status is learned
   from a successful query, so jump once and come back);
3. If it fails: look at `~/.dsh/logs/dsh-ide-window.log` and the DSH startup log. The usual causes are a wrong
   `command` path, a deleted `initializationOptions`, or a YAML conflict.

## Notes

{{NOTE}}

## Uninstall (when needed)

Remove the entry added in step 2, restart DSH, then run:

```bash
{{REMOVE}}
```
