# For an AI assistant: remove the "{{LANGUAGE}}" language service from DSH

Hand this guide to any AI assistant (pasting it into a DSH conversation works too). Remove only
"{{SERVER}}"; leave every other language service untouched.

## 0. Probe first

1. Find the DSH profile directory: `$DSH_HOME/profiles/` (`~/.dsh/profiles` by default). The one with
   `dsh-ide-window` is the target (look at each profile's `package.json`);
2. back up the configuration: `cp <profile>/cordis.patch.yml <profile>/cordis.patch.yml.bak`;
3. do not modify the DSH application itself.

## 1. Remove the configuration

Edit `<profile>/cordis.patch.yml` and remove the entries under `config.servers` of
`@deepseek-ai/dsh-lsp-stdio`: {{SERVER_ID}}.

- Leave other `servers.*` entries untouched;
- if `servers` becomes empty, the whole `dsh-lsp-stdio` block may stay (DSH accepts an empty map).
- **Do not remove the pipeline packages with it**: `@deepseek-ai/dsh-lsp` / `@deepseek-ai/dsh-lsp-stdio` are shared
  DSH-side pieces and cost nothing while unused; remove them (and the `lsp` / `lsp-stdio` rows in
  `cordis.patch.yml`) only when you want code navigation gone entirely.

## 2. Restart DSH

Fully quit (`⌘Q` / tray Quit) and reopen. The configuration is read at startup only.

## 3. Remove the server itself (optional)

Skip this step if another editor on the machine still uses this server:

```bash
{{REMOVE}}
```

- Remove only the global copy; a package of the same name inside a project's `node_modules` stays.
- Some packages are dependencies of other tools (for example `typescript`), so check whether anything else uses
  the global copy first — when unsure, remove only the language server and keep `typescript`.

## 4. Verify

1. Settings → "Code workspace" → "Language servers": this row shows "not configured";
2. double-clicking a symbol in a {{EXT_HINT}} file now offers the install guide (proof that the server is no
   longer used);
3. navigation for other languages (Java, for example) is unaffected.
