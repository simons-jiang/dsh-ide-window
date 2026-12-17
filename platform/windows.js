/**
 * Windows: drive-letter paths and `.bat` launchers.
 */
import { homedir } from 'node:os'

/** @type {import('./contract.js').IdePlatform} */
export const windowsPlatform = {
  name: 'windows',
  // Windows compares paths case-insensitively, and tools disagree on the drive
  // letter's case (`c:/…` from the language server, `C:/…` from the workspace);
  // the drive letter is canonicalised here so the rest of the plugin can keep
  // comparing strings.
  toPosix: (path) => String(path ?? '').replace(/\\/g, '/').replace(/^([a-z]):/, (_, drive) => `${drive.toUpperCase()}:`),
  toNative: (path) => String(path ?? '').replace(/\//g, '\\'),
  isAbsolutePath: (path) => {
    const text = windowsPlatform.toPosix(path)
    // A drive letter, a UNC share, or a rooted path on the current drive.
    return /^[A-Za-z]:\//.test(text) || text.startsWith('//') || text.startsWith('/')
  },
  expandUserPath: (path) => {
    const home = homedir()
    return String(path ?? '')
      .replace(/\$\{user\.home\}/g, home)
      .replace(/\$\{env\.USERPROFILE\}/g, home)
      .replace(/\$\{env\.HOME\}/g, home)
      .replace(/^~(?=[\\/])/, home)
  },
  ripgrepSuffixes: [
    '@vscode/ripgrep-win32-x64/bin/rg.exe',
    '@vscode/ripgrep-win32-arm64/bin/rg.exe',
    // 32 位 Windows 的 DSH 依赖里也有这个包，顺手列上；找不到还有 PATH/Node 兜底
    '@vscode/ripgrep-win32-ia32/bin/rg.exe',
    '@vscode/ripgrep/bin/rg.exe',
  ],
  // Node (CVE-2024-27980) refuses to spawn a .bat/.cmd without a shell. The
  // licence verbs take no arguments that contain spaces, so a shell is safe.
  needsShell: (path) => /\.(bat|cmd)$/i.test(String(path ?? '')),
  // npm 在 Windows 上是 `npm.cmd`，spawn 必须带 shell（CVE-2024-27980 之后）。
  packageManagerCommand: 'npm.cmd',
}
