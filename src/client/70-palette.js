/**
 * Search Everywhere.
 *
 * One dialog over the sources this plugin can answer truthfully:
 *
 * - classes — code files whose name is the class (Java's layout makes the file
 *   name the class name), labelled with the fully qualified name
 * - symbols — declaration-shaped lines whose identifier starts with the typed
 *   text: types, methods, fields and constants, with their declaring class
 * - files   — the Host's workspace file search (names or `/`-joined paths)
 * - text    — content matches in every text file, documentation included
 * - actions — the panel's own commands
 *
 * DSH's LSP seam exposes definition, references, implementation and hover only,
 * so no symbol table reaches a Client half. 「符号」 is therefore a text
 * heuristic over declarations, not an index: it matches the identifier prefix,
 * shows the declaring class derived from the path, and may also list a local
 * variable that looks exactly like a field. 「类」 has no such caveat — one
 * public class per file is a Java convention, not a guess.
 */

/** Palette categories, in tab order. The merged view is the default. */
const IDE_PALETTE_CATEGORIES = ['all', 'class', 'api', 'symbol', 'files', 'text', 'actions']

/** Largest number of rows each source contributes. */
const IDE_PALETTE_FILES = 40
const IDE_PALETTE_SYMBOL = 60
const IDE_PALETTE_TEXT = 60
/** API 视图最多读几个 controller 文件（每个文件解析一次）。 */
const IDE_PALETTE_API_FILES = 60
const IDE_PALETTE_API = 60
/** Endpoint metadata is reused across keystrokes; a workspace edit changes it. */
const IDE_PALETTE_API_INDEX_TTL_MS = 30000
const ideApiIndexCache = new Map()

/**
 * 组词刚结束多久内的回车仍算输入法的（毫秒）。
 *
 * 有些输入法（Windows 的搜狗、部分 macOS 输入法）先发 `compositionend`、再发
 * 那次 `keydown`，此时 `isComposing` 已经是 false；不给一小段宽限期的话，用户
 * 按回车把拼音上屏，弹窗就顺手打开了当前选中的结果。
 */
const IDE_PALETTE_IME_SETTLE_MS = 80

/**
 * Source suffixes the class and symbol views search.
 *
 * Deliberately the languages this plugin highlights, minus data/document
 * formats (md, txt, json, xml, yaml, properties): those stay in 「文本」, which
 * is what keeps a name search free of pom files and README matches. Add a
 * suffix here to widen the view; the Host accepts it as a glob, nothing else.
 */
const IDE_CODE_EXTENSIONS = [
  'java', 'kt', 'kts', 'scala', 'groovy', 'gradle',
  'js', 'mjs', 'cjs', 'jsx', 'ts', 'tsx', 'mts', 'cts', 'vue',
  'py', 'go', 'rs', 'c', 'h', 'cpp', 'cc', 'hpp', 'cs', 'php', 'rb', 'swift',
  'sh', 'bash', 'zsh', 'sql', 'proto', 'graphql', 'gql',
]

/** Membership test for the extension list above. */
const IDE_CODE_EXTENSION_SET = new Set(IDE_CODE_EXTENSIONS)

/** Whether one workspace-relative path is a source file these views search. */
function ideIsCodePath(path) {
  const name = String(path ?? '')
  const dot = name.lastIndexOf('.')
  return dot >= 0 && IDE_CODE_EXTENSION_SET.has(name.slice(dot + 1).toLowerCase())
}

/** `src/main/java/com/x/Y.java` → `com.x.Y`; any other path keeps its shape. */
function ideFqnOf(path) {
  const text = idePlatform.toPosix(path)
  const match = /(?:^|\/)src\/(?:main|test)\/(?:java|kotlin|kts|scala|groovy)\/(.+)$/i.exec(text)
  const tail = match === null ? text : match[1]
  return tail.replace(/\.[^./]+$/, '').replace(/\//g, '.')
}

/**
 * 「复制引用」的格式：`com.x.Y` 或 `com.x.Y#member`。
 *
 * 只有 `src/main|test/java|kotlin|…` 下的源码才有这种引用；其他文件返回空串，
 * 调用方保留原来的 `@路径` 引用作为兜底。成员就是类本身时只给类名。
 */
function ideCodeReferenceOf(path, symbol) {
  const text = idePlatform.toPosix(String(path ?? ''))
  const match = /(?:^|\/)src\/(?:main|test)\/(?:java|kotlin|kts|scala|groovy)\/(.+)$/i.exec(text)
  if (match === null) return ''
  const fqn = match[1].replace(/\.[^./]+$/, '').replace(/\//g, '.')
  const member = String(symbol ?? '').trim()
  if (member === '' || member === fqn.split('.').pop()) return fqn
  return `${fqn}#${member}`
}

/** import 行 → 简单名到全限定名的映射（`import com.x.Foo;` → Foo → com.x.Foo）。 */
function ideImportMapOf(lines) {
  const map = new Map()
  for (const line of lines) {
    const match = /^\s*import\s+(?:static\s+)?([\w.$]+)\s*;/.exec(line)
    if (match === null) continue
    const fqn = match[1]
    const simple = fqn.slice(fqn.lastIndexOf('.') + 1)
    if (simple !== '*' && !map.has(simple)) map.set(simple, fqn)
  }
  return map
}

/** `package com.x;` → com.x */
function idePackageOf(lines) {
  for (const line of lines) {
    const match = /^\s*package\s+([\w.]+)\s*;/.exec(line)
    if (match !== null) return match[1]
  }
  return ''
}

/** java.lang 里不带 import 就能用的类型；复制引用时补成 java.lang.X。 */
const IDE_JAVA_LANG_TYPES = new Set([
  'Boolean', 'Byte', 'Character', 'CharSequence', 'Class', 'Comparable', 'Double', 'Enum',
  'Error', 'Exception', 'Float', 'IllegalArgumentException', 'IllegalStateException',
  'Integer', 'Iterable', 'Long', 'Math', 'Number', 'Object', 'Runnable', 'RuntimeException',
  'Short', 'String', 'StringBuffer', 'StringBuilder', 'System', 'Thread', 'Void',
])

/** 方法声明的原始参数列表（跨行也拼全；返回的是 `类型 名字` 原样文本）。 */
function ideParameterPartsOf(lines, declarationIndex, name) {
  const list = Array.isArray(lines) ? lines : []
  const start = Number.isFinite(declarationIndex) ? Math.max(0, declarationIndex) : 0
  const label = String(name ?? '')
  const head = String(list[start] ?? '')
  const at = head.indexOf(`${label}(`)
  if (at < 0) return []
  // 从 `名字(` 之后开始；参数列表可能换行，最多接 8 行，括号配平就停。
  let text = head.slice(at + label.length + 1)
  let end = -1
  for (let offset = 0; offset < 8 && start + offset < list.length; offset += 1) {
    if (offset > 0) text += ` ${String(list[start + offset] ?? '').trim()}`
    let depth = 0
    end = -1
    for (let index = 0; index < text.length; index += 1) {
      const char = text[index]
      if (char === '(') depth += 1
      else if (char === ')') {
        if (depth === 0) {
          end = index
          break
        }
        depth -= 1
      }
    }
    if (end >= 0) break
  }
  if (end < 0) return []
  const inner = text.slice(0, end)
  const parts = []
  let current = ''
  let angle = 0
  let paren = 0
  for (const char of inner) {
    if (char === '<') angle += 1
    else if (char === '>') angle = Math.max(0, angle - 1)
    else if (char === '(') paren += 1
    else if (char === ')') paren = Math.max(0, paren - 1)
    if (char === ',' && angle === 0 && paren === 0) {
      parts.push(current.trim())
      current = ''
      continue
    }
    current += char
  }
  if (current.trim() !== '') parts.push(current.trim())
  return parts
}

/**
 * 参数列表 → 全限定类型列表（复制引用用的写法）。
 *
 * `String billType, Long objectId` → `java.lang.String, java.lang.Long`；
 * 泛型里的名字也按 import 补全；基本类型保持原样。
 */
function ideParameterTypesOf(parts, imports) {
  const qualify = (typeText) => String(typeText).replace(/\b[A-Z][A-Za-z0-9_$]*\b/g, (name) => {
    if (imports !== undefined && imports.has(name)) return imports.get(name)
    if (IDE_JAVA_LANG_TYPES.has(name)) return `java.lang.${name}`
    return name
  })
  return parts
    .map((part) => part.replace(/@[\w.]+(?:\([^)]*\))?\s*/g, '').replace(/\bfinal\b\s*/g, '').trim())
    .map((part) => {
      if (part === '') return ''
      const tokens = part.split(/\s+/).filter((token) => token !== '')
      // 名称是最后一个 token；只剩一个 token 说明只有类型（无参名）。
      const typeText = tokens.length <= 1 ? tokens[0] : tokens.slice(0, -1).join(' ')
      if (typeText === '' || typeText === '...') return ''
      return qualify(typeText)
    })
    .filter((type) => type !== '')
}

/**
 * 复制引用用的成员引用：重载时补上参数类型。
 *
 * 同一个类里只有这一个方法时给 `com.x.Y#generate`；有同名方法时给
 * `com.x.Y#generate(java.lang.String, java.lang.Long)`——否则读引用的人
 * 根本分不清是哪一个。
 */
async function ideSymbolReferenceOf(store, path, symbol, line) {
  const base = ideCodeReferenceOf(path, symbol)
  if (base === '' || !base.includes('#') || !Number.isFinite(line) || line < 1) return base
  let lines = []
  try {
    lines = await store.readLines(path)
  } catch (error) {
    void error
    return base
  }
  if (!Array.isArray(lines)) return base
  const declarations = ideDeclarations(lines, 0, lines.length).filter((entry) => entry.name === symbol)
  if (declarations.length < 2) return base
  const declaration = declarations.find((entry) => entry.index + 1 === line)
    ?? ideEnclosingDeclaration(lines, line)
    ?? declarations[0]
  const types = ideParameterTypesOf(ideParameterPartsOf(lines, declaration.index, symbol), ideImportMapOf(lines))
  if (types.length === 0) return base
  return `${base}(${types.join(', ')})`
}

/** The class name a code file declares: its own name without the suffix. */
function ideClassName(path) {
  // 依赖源码标签的路径是 `#jar#<全限定名>`，不是工作区路径：类名是最后一段。
  const text = String(path ?? '')
  if (text.startsWith('#jar#')) return text.slice('#jar#'.length).split('.').pop() ?? ''
  return ideBasename(text).replace(/\.[^.]+$/, '')
}

/**
 * A ripgrep pattern for declarations whose identifier *starts with* `query`.
 *
 * Prefix, not substring, is the useful shape of a symbol search: typing
 * `operat` should list `operatorId`, `operateType` and `OperationTypeEnum`, the
 * way an IDE does. Three shapes are declarations in a Java-shaped source:
 *
 *  1. a type (`class`, `interface`, `enum`, `record`, and their `export`ed form);
 *  2. a typed member or method (a leading type, then the name, then `; = ( ,`);
 *  3. an enum constant or untyped constant at the start of its line;
 *  4. a script declaration (`function`, `def`, `const`, …), so a JS or Python
 *     workspace is not silently unsearchable.
 *
 * A query that is not an identifier (a package, a path, `a.b.C`) yields an
 * empty pattern: that is what the file/class search is for, and escaping
 * arbitrary text into ripgrep's dialect would be guessing.
 */
function ideSymbolPattern(query) {
  const name = String(query ?? '').trim()
  if (!/^[A-Za-z_$][\w$]{0,63}$/.test(name)) return ''
  // The identifier is case-insensitive, the surrounding shapes are not: a
  // global `(?i)` would make the leading-type rule treat `return` as a type and
  // call `return bill;` a declaration. Inline flags are not portable across
  // ripgrep builds (Windows rejects them), so spell the identifier as letter
  // classes instead; the same pattern then also compiles in JavaScript for the
  // no-ripgrep fallback.
  const typed = [...name].map((char) => /[A-Za-z]/.test(char)
    ? `[${char.toLowerCase()}${char.toUpperCase()}]`
    : char.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('')
  const modifiers = '(?:(?:public|private|protected|static|final|abstract|synchronized|native|transient|volatile|default|sealed|non-sealed)\\s+)*'
  const type = '(?:[A-Z][\\w$]*(?:<[^>]*>)?(?:\\[\\])*|void|int|long|short|byte|char|boolean|float|double)'
  return [
    `^\\s*${modifiers}(?:class|interface|enum|record)\\s+${typed}[\\w$]*`,
    `^[ \t]{0,4}${modifiers}(?:${type}\\s+)+${typed}[\\w$]*\\s*[;=(]`,
    `^\\s*${typed}[A-Z0-9_]*\\s*[(,;]`,
    `^\\s*(?:export\\s+)?(?:default\\s+)?(?:async\\s+)?(?:function|func|fn|class|interface|enum|type|const|let|var|def)\\s+${typed}[\\w$]*`,
  ].join('|')
}

/**
 * The identifier one declaration-shaped line declares, and what kind it is.
 *
 * @returns `{ name, kind }` (`type` | `method` | `field`), or `undefined` when
 *   the line names nothing that starts with the typed text.
 */
function ideSymbolOfLine(line, query) {
  const text = String(line ?? '')
  const typed = String(query ?? '').trim()
  if (text === '' || typed === '') return undefined
  const found = new RegExp(`(?:^|[^\\w$])(${typed}[\\w$]*)`, 'i').exec(text)
  if (found === null) return undefined
  const name = found[1]
  if (new RegExp(`\\b(?:class|interface|enum|record)\\s+${name}\\b`).test(text)) return { name, kind: 'type' }
  if (new RegExp(`${name}\\s*\\(`).test(text)) return { name, kind: 'method' }
  return { name, kind: 'field' }
}

/** Spring 的映射注解 → HTTP 动词；`RequestMapping` 的动词从 `method=` 里读。 */
const IDE_API_MAPPINGS = [
  ['GetMapping', 'GET'],
  ['PostMapping', 'POST'],
  ['PutMapping', 'PUT'],
  ['DeleteMapping', 'DELETE'],
  ['PatchMapping', 'PATCH'],
  ['RequestMapping', ''],
]

/** 一行是不是映射注解的开头；是就返回注解名。 */
function ideApiAnnotationName(line) {
  const trimmed = String(line ?? '').trim()
  const found = /^@(Get|Post|Put|Delete|Patch|Request)Mapping\b/.exec(trimmed)
  return found === null ? undefined : `${found[1]}Mapping`
}

/**
 * 从注解开始往下拼到括号配平（Spring 的注解常常换行写）。
 *
 * @returns `{ name, text, span }` 或 undefined。
 */
/** 从 `index` 行开始拼一个注解（括号没配平就续行，最多 6 行）；不是该注解返回 undefined。 */
function ideAnnotationTextAt(lines, index, name) {
  const list = Array.isArray(lines) ? lines : []
  const trimmed = String(list[index] ?? '').trim()
  if (!new RegExp(`^@${name}\\b`).test(trimmed)) return undefined
  let text = ''
  let span = 1
  for (let offset = 0; offset < 6 && index + offset < list.length; offset += 1) {
    const part = String(list[index + offset] ?? '').trim()
    text = offset === 0 ? part : `${text} ${part}`
    span = offset + 1
    let balance = 0
    for (const char of text) {
      if (char === '(') balance += 1
      else if (char === ')') balance -= 1
    }
    // 没有括号的注解（`@GetMapping` 单独一行）到这一行就结束。
    if (!text.includes('(') || balance <= 0) break
  }
  return { text, span }
}

function ideApiAnnotationAt(lines, index) {
  const list = Array.isArray(lines) ? lines : []
  const name = ideApiAnnotationName(list[index])
  if (name === undefined) return undefined
  const found = ideAnnotationTextAt(list, index, name)
  return found === undefined ? undefined : { name, text: found.text, span: found.span }
}

/** Feign 客户端注解：它的 `path` 是整组接口的公共前缀。 */
function ideApiFeignAt(lines, index) {
  return ideAnnotationTextAt(lines, index, 'FeignClient')
}

/** 注解里的路径字面量；`produces = "application/json"` 这类值不算路径。 */
function ideApiPathsOf(text) {
  const found = []
  const regex = /["']([^"']*)["']/g
  let match
  while ((match = regex.exec(String(text ?? ''))) !== null) {
    const value = match[1]
    // `produces = "application/json"` / `consumes = "text/plain"` 是媒体类型，
    // 不是路径；路径可以以 `/` 开头，也可以是相对的（`"list"`）。
    if (value === '' || /\s/.test(value) || /^[\w.+-]+\/[\w.+-]+$/.test(value)) continue
    found.push(value)
  }
  return found
}

/** 注解对应的动词；`@RequestMapping` 读 `method = RequestMethod.X`，没有就是 ANY。 */
function ideApiVerbOf(name, text) {
  const known = IDE_API_MAPPINGS.find((pair) => pair[0] === name)
  if (known === undefined) return undefined
  if (known[1] !== '') return known[1]
  const found = /method\s*=\s*(?:RequestMethod\.)?([A-Z]+)/.exec(String(text ?? ''))
  return found === null ? '' : found[1]
}

/** 从注解后面找方法声明（跳过其他注解、注释与空行）。 */
function ideApiMethodAfter(lines, index) {
  const list = Array.isArray(lines) ? lines : []
  for (let offset = 0; offset < 6 && index + offset < list.length; offset += 1) {
    const line = String(list[index + offset] ?? '')
    const trimmed = line.trim()
    if (trimmed === '' || trimmed.startsWith('@') || trimmed.startsWith('//') || trimmed.startsWith('*') || trimmed.startsWith('/*')) continue
    const found = /([A-Za-z_$][\w$]*)\s*\(/.exec(line)
    if (found === null) continue
    const name = found[1]
    if (['if', 'for', 'while', 'switch', 'return', 'new', 'catch'].includes(name)) continue
    return { name, line: index + offset + 1 }
  }
  return undefined
}

/** 拼接类级前缀与方法级路径，保证单个前缀斜杠。 */
function ideApiJoinPath(base, sub) {
  const join = (value) => String(value ?? '').trim().replace(/\/{2,}/g, '/')
  const left = join(base).replace(/\/+$/, '')
  const right = join(sub)
  if (left === '' && right === '') return '/'
  if (left === '') return right.startsWith('/') ? right : `/${right}`
  if (right === '') return left
  return `${left}${right.startsWith('/') ? '' : '/'}${right}`
}

/**
 * 一份 Java 文件里的接口端点：类上的 `@RequestMapping` + 方法上的映射注解。
 *
 * 返回 `{ verb, path, name, line, methodLine }`；`line` 是注解行，`methodLine`
 * 是方法声明行（跳转落在这里）。
 */
function ideApiEndpointsOf(lines) {
  const list = Array.isArray(lines) ? lines : []
  const endpoints = []
  const classIndex = list.findIndex((line) => {
    const trimmed = String(line ?? '').trim()
    if (trimmed === '' || trimmed.startsWith('//') || trimmed.startsWith('*') || trimmed.startsWith('/*')) return false
    return /\b(?:class|interface|enum|record)\s+[A-Za-z_$]/.test(line)
  })
  let base = ''
  let feign = false
  let client = ''
  for (let index = 0; index < (classIndex < 0 ? 0 : classIndex); index += 1) {
    const mapping = ideApiAnnotationAt(list, index)
    if (mapping !== undefined && mapping.name === 'RequestMapping') {
      const paths = ideApiPathsOf(mapping.text)
      if (paths.length > 0) base = paths[0]
      index += mapping.span - 1
      continue
    }
    const feignAt = ideApiFeignAt(list, index)
    if (feignAt === undefined) continue
    // Feign 客户端的 `path` 与类级 `@RequestMapping` 会叠加在前缀上；
    // `name`/`value` 只是服务名，不是路径。
    feign = true
    const nameMatch = /(?:name|value)\s*=\s*"([^"]+)"/.exec(feignAt.text)
    client = nameMatch === null ? '' : nameMatch[1]
    const pathMatch = /path\s*=\s*"([^"]*)"/.exec(feignAt.text)
    if (pathMatch !== null && pathMatch[1] !== '') base = ideApiJoinPath(pathMatch[1], base)
    index += feignAt.span - 1
  }
  for (let index = classIndex < 0 ? 0 : classIndex; index < list.length; index += 1) {
    const annotation = ideApiAnnotationAt(list, index)
    if (annotation === undefined) continue
    const verb = ideApiVerbOf(annotation.name, annotation.text)
    index += annotation.span - 1
    if (verb === undefined) continue
    const method = ideApiMethodAfter(list, index + 1)
    if (method === undefined) continue
    const paths = ideApiPathsOf(annotation.text)
    const candidates = paths.length > 0 ? paths : ['']
    for (const candidate of candidates) {
      endpoints.push({
        verb: verb === '' ? 'ANY' : verb,
        path: ideApiJoinPath(base, candidate),
        name: method.name,
        line: index - annotation.span + 2,
        methodLine: method.line,
        feign,
        client,
      })
    }
  }
  return endpoints
}

/** 查询命中某个端点：路径、方法名或 `动词 路径` 里包含查询词。 */
function ideApiMatches(endpoint, query) {
  const needle = String(query ?? '').trim().toLowerCase()
  if (needle === '') return true
  const path = String(endpoint?.path ?? '').toLowerCase()
  const name = String(endpoint?.name ?? '').toLowerCase()
  return path.includes(needle) || name.includes(needle) || `${String(endpoint?.verb ?? '').toLowerCase()} ${path}`.includes(needle)
}

/**
 * Build (or reuse) the API endpoint index for one workspace.
 *
 * The old path ran a workspace-wide grep and read up to sixty Java files again
 * on every keystroke. The grep + reads now happen once per TTL, and queries
 * filter the returned rows in memory. Abort signals stop an in-flight build
 * before its result is cached.
 */
async function ideApiIndexFor(store, root, signal) {
  const now = Date.now()
  const cached = ideApiIndexCache.get(root)
  if (cached !== undefined && now - cached.at < IDE_PALETTE_API_INDEX_TTL_MS) {
    return { ok: true, endpoints: cached.endpoints }
  }
  const found = await ideGrepQuery(root, '@(?:Get|Post|Put|Delete|Patch|Request)Mapping', {
    extensions: ['java'],
    caseSensitive: true,
    ...(signal === undefined ? {} : { signal }),
  })
  if (signal?.aborted === true) return { ok: false, error: 'aborted' }
  if (found.ok !== true) return { ok: false, error: found.error }
  const paths = []
  const seenPaths = new Set()
  for (const match of found.matches) {
    if (seenPaths.has(match.path)) continue
    seenPaths.add(match.path)
    paths.push(match.path)
    if (paths.length >= IDE_PALETTE_API_FILES) break
  }
  const endpoints = []
  for (const filePath of paths) {
    const lines = await store.readLines(filePath)
    if (signal?.aborted === true) return { ok: false, error: 'aborted' }
    if (!Array.isArray(lines)) continue
    for (const endpoint of ideApiEndpointsOf(lines)) endpoints.push({ ...endpoint, file: filePath })
  }
  if (ideApiIndexCache.size >= 4 && !ideApiIndexCache.has(root)) {
    const oldest = ideApiIndexCache.keys().next()
    if (oldest.done !== true) ideApiIndexCache.delete(oldest.value)
  }
  ideApiIndexCache.set(root, { at: Date.now(), endpoints })
  return { ok: true, endpoints }
}

/** 接口端点的匹配度：路径完全相等 > 后缀 > 前缀 > 包含 > 方法名。 */
function ideApiRank(endpoint, query) {
  const needle = String(query ?? '').trim().toLowerCase()
  if (needle === '') return 0
  const path = String(endpoint?.path ?? '').toLowerCase()
  const name = String(endpoint?.name ?? '').toLowerCase()
  if (path === needle) return 100
  if (path.endsWith(needle)) return 90
  if (path.startsWith(needle)) return 85
  if (path.includes(needle)) return 70
  if (name.startsWith(needle)) return 50
  if (name.includes(needle)) return 40
  return 0
}

/**
 * Turn one typed expression into the file queries that can actually match.
 *
 * A reference addresses code as `a.b.C#member`, which matches neither a file name nor
 * file content. Java's own layout is the bridge: `a.b.C` is `a/b/C.java`, so the
 * dots become a path query, and the simple name is kept as a second query for
 * classes that live somewhere else.
 *
 * @returns `{ queries, member }` — queries to run, and the member after `#`.
 */
function idePaletteFileQueries(raw) {
  const text = String(raw ?? '').trim()
  if (text === '') return { queries: [], member: '', params: [] }
  const cut = text.indexOf('#')
  const typePart = cut < 0 ? text : text.slice(0, cut)
  const memberPart = cut < 0 ? '' : text.slice(cut + 1).trim()
  // 引用可以带签名：`Class#method(java.lang.String, java.lang.Long)`。
  // 成员名只取 `(` 之前，参数列表留着按个数/类型挑重载。
  const open = memberPart.indexOf('(')
  const close = memberPart.lastIndexOf(')')
  const member = (open < 0 ? memberPart : memberPart.slice(0, open)).trim()
  const params = open >= 0 && close > open ? ideReferenceParamNames(memberPart.slice(open + 1, close)) : []
  const queries = []
  if (typePart.includes('.')) {
    queries.push(typePart.replace(/\./g, '/'))
    const simple = typePart.slice(typePart.lastIndexOf('.') + 1)
    if (simple !== '') queries.push(simple)
  } else if (typePart !== '') {
    queries.push(typePart)
  }
  return { queries: [...new Set(queries)], member, params }
}

/** 引用签名里的参数列表 → 类型文本数组（泛型里的逗号不拆）。 */
function ideReferenceParamNames(text) {
  const parts = []
  let current = ''
  let angle = 0
  for (const char of String(text ?? '')) {
    if (char === '<') angle += 1
    else if (char === '>') angle = Math.max(0, angle - 1)
    if (char === ',' && angle === 0) {
      parts.push(current)
      current = ''
      continue
    }
    current += char
  }
  if (current.trim() !== '') parts.push(current)
  return parts.map((part) => part.trim()).filter((part) => part !== '')
}

/** Directory part of a workspace-relative path, or `''`. */
function ideDirOf(path) {
  const cut = path.lastIndexOf('/')
  return cut < 0 ? '' : path.slice(0, cut)
}

/** Whether `word` sits on identifier boundaries inside `text` at `at`. */
function ideWordEdges(text, at, length) {
  const before = at === 0 ? '' : text[at - 1]
  const after = at + length >= text.length ? '' : text[at + length]
  return { start: !/[\w$]/.test(before), end: !/[\w$]/.test(after) }
}

/**
 * How well one matched line fits the typed text; higher is a closer match.
 *
 * Ordering is the whole point of a search box, and ripgrep's own order is by
 * traversal, not by fit. The tiers are the ones a reader expects:
 *
 *  1. the typed text appears as a whole identifier (`getById`);
 *  2. it appears at the start of an identifier (`getBy` in `getById`);
 *  3. it appears inside a word (`set` in `offset`);
 *  4. it did not appear literally at all — the query is a pattern, e.g. `get\w+`.
 *
 * Inside a tier a declaration-shaped line (`name;`, `name =`, `name(`) outranks
 * a usage, an earlier column outranks a later one, and a shorter line outranks a
 * long one, so the answer is stable enough to trust across keystrokes.
 */
function ideMatchRank(text, needle) {
  if (needle === '') return 0
  const line = String(text ?? '')
  const at = line.toLowerCase().indexOf(needle.toLowerCase())
  if (at < 0) return 0
  const edges = ideWordEdges(line, at, needle.length)
  const tail = line.slice(at + needle.length)
  // `receiver.name` is a usage wherever it appears; `name =` / `name;` / `name(`
  // is how a declaration is written, so the declaration wins the tie.
  const memberAccess = at > 0 && line[at - 1] === '.'
  let rank = edges.start && edges.end ? 100 : edges.start ? 60 : 20
  if (!memberAccess && edges.start && /^\s*[;=(,:]/.test(tail)) rank += 15
  if (memberAccess) rank -= 5
  if (line.includes(needle)) rank += 3
  rank -= Math.min(9, Math.floor(at / 10))
  rank -= Math.min(5, Math.floor(line.length / 60))
  return rank
}

/**
 * How well a file path fits: its own name first, then the directory.
 *
 * The name is compared both whole and without its suffix, so `OrderService`
 * finds `OrderService.java` exactly while `config.yml` still matches its own
 * full name.
 */
function ideFileRank(path, needle) {
  if (needle === '') return 0
  const name = ideBasename(path).toLowerCase()
  const stem = name.replace(/\.[^.]+$/, '')
  const wanted = needle.toLowerCase()
  if (name === wanted || stem === wanted) return 100
  if (name.startsWith(wanted) || stem.startsWith(wanted)) return 80
  const at = name.indexOf(wanted)
  if (at >= 0) return 40
  return String(path).toLowerCase().includes(wanted) ? 10 : 0
}

/** How well a symbol fits: an exact name first, then a prefix; types rank up. */
function ideSymbolRank(symbol, needle) {
  if (needle === '') return 0
  const name = String(symbol?.name ?? '').toLowerCase()
  const wanted = needle.toLowerCase()
  const base = name === wanted ? 100 : name.startsWith(wanted) ? 80 : 40
  return base + (symbol?.kind === 'type' ? 5 : 0)
}

/** How well a command label fits: an exact name beats a contained one. */
function ideActionRank(label, needle) {
  if (needle === '') return 0
  const text = String(label ?? '').toLowerCase()
  const wanted = needle.toLowerCase()
  if (text === wanted) return 100
  if (text.startsWith(wanted)) return 80
  return text.includes(wanted) ? 40 : 0
}

/**
 * Sort rows by `rankOf`, best first.
 *
 * The original index is the tie-breaker, so equal ranks keep the order the Host
 * returned instead of shuffling on every keystroke.
 */
function ideRankRows(rows, rankOf) {
  return rows
    .map((row, index) => ({ row, index, rank: rankOf(row) }))
    .sort((left, right) => right.rank - left.rank || left.index - right.index)
    .map((entry) => entry.row)
}

/**
 * Flatten the enabled sources into one keyboard-navigable, ranked list.
 *
 * In the merged view a source file shows up once, under 「类」: repeating it under
 * 「文件」 would only make the list longer. Text matches inside source files *are*
 * kept (a comment or a string literal is not a symbol), except for a line that
 * the symbol results already list — 「所有」 must never be narrower than 「文本」.
 * The dedicated tabs still list everything their own way.
 */
function idePaletteEntries({ category, classes, api = [], symbols, files, text, actions, query = '' }) {
  const needle = String(query).trim()
  const merged = category === 'all'
  const entries = []
  if (merged || category === 'class') {
    for (const item of ideRankRows(classes, (row) => ideFileRank(row.path, needle))) {
      // `C#member` 已经在数据层解析出了成员行：不带上就只会打开文件顶部。
      entries.push({ key: `k:${item.path}`, kind: 'class', label: item.name, detail: item.fqn, path: item.path, line: item.line })
    }
  }
  if (merged || category === 'api') {
    for (const item of ideRankRows(api, (row) => ideApiRank(row, needle))) {
      entries.push({
        key: `i:${item.file}:${item.methodLine}:${item.path}`,
        kind: 'api',
        label: `${item.verb} ${item.path}`,
        detail: `${ideClassName(item.file)}#${item.name}${item.feign === true ? ' · Feign' : ''}`,
        path: item.file,
        line: item.methodLine,
      })
    }
  }
  if (merged || category === 'symbol') {
    for (const item of ideRankRows(symbols, (row) => ideSymbolRank(row, needle))) {
      entries.push({
        key: `s:${item.path}:${item.line}`,
        kind: 'symbol',
        symbolKind: item.kind,
        label: item.name,
        detail: item.fqn,
        path: item.path,
        line: item.line,
      })
    }
  }
  if (merged || category === 'files') {
    const visible = merged ? files.filter((file) => !ideIsCodePath(file.path)) : files
    for (const file of ideRankRows(visible, (row) => ideFileRank(row.path, needle))) {
      entries.push({
        key: `f:${file.path}`,
        kind: 'files',
        label: ideBasename(file.path),
        detail: ideDirOf(file.path),
        path: file.path,
        line: file.line,
      })
    }
  }
  if (merged || category === 'text') {
    // A symbol already lists its own line; every other hit still belongs here.
    const listed = new Set(
      entries.filter((entry) => entry.line !== undefined).map((entry) => `${entry.path}:${entry.line}`),
    )
    for (const match of ideRankRows(text, (row) => ideMatchRank(row.text, needle))) {
      if (merged && listed.has(`${match.path}:${match.line}`)) continue
      entries.push({
        key: `t:${match.path}:${match.line}`,
        kind: 'text',
        label: `${ideBasename(match.path)}:${match.line}`,
        detail: match.text,
        path: match.path,
        line: match.line,
      })
    }
  }
  if (merged || category === 'actions') {
    for (const action of ideRankRows(actions, (row) => ideActionRank(row.label, needle))) {
      entries.push({ key: `a:${action.id}`, kind: 'actions', label: action.label, detail: '', action })
    }
  }
  return entries
}

/** Whether a matched line is a comment or an annotation rather than a declaration. */
function ideIsDeclarationLine(text) {
  const trimmed = String(text ?? '').trim()
  if (trimmed === '') return false
  if (trimmed.startsWith('*') || trimmed.startsWith('//') || trimmed.startsWith('@')) return false
  return true
}

/** Rank one member match: a real modifier-bearing declaration wins, then any code line. */
function idePickPaletteDeclaration(rows) {
  const code = rows.filter((row) => ideIsDeclarationLine(row.text))
  const declaration = code.find((row) => /\b(public|private|protected|static|final|abstract)\b/.test(row.text))
  return declaration ?? code[0]
}

/**
 * Find the line of `member` inside one file.
 *
 * A bare word is not enough: `detail` also appears inside `OrderDetailResp`,
 * so the search is case-sensitive, scoped to the file, and shaped like a
 * declaration (`name(` for methods, `name;`/`name =` for fields). Comments and
 * annotations are dropped before ranking.
 *
 * @returns the 1-based line, or `undefined` when nothing matches.
 */
async function ideMemberLine(store, root, filePath, member, params, isCancelled, signal) {
  let lines = []
  try {
    lines = await store.readLines(filePath)
  } catch (error) {
    void error
  }
  if (isCancelled()) return undefined
  if (Array.isArray(lines) && lines.length > 0) {
    const declarations = ideDeclarations(lines, 0, lines.length).filter((entry) => entry.name === member)
    if (declarations.length > 0) {
      if (params.length === 0) return declarations[0].index + 1
      const imports = ideImportMapOf(lines)
      const simpleOf = (type) => String(type).split('.').pop().replace(/<.*$/, '').trim()
      const wanted = params.map(simpleOf)
      const match = declarations.find((entry) => {
        const types = ideParameterTypesOf(ideParameterPartsOf(lines, entry.index, member), imports).map(simpleOf)
        return types.length === wanted.length && types.every((type, index) => type === wanted[index])
      })
      if (match !== undefined) return match.index + 1
    }
  }
  // 字段、或读不出声明时退回原来的 grep 选择。
  const escaped = member.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  const patterns = [`\\b${escaped}\\s*\\(`, `\\b${escaped}\\s*[;=]`]
  for (const pattern of patterns) {
    const found = await ideGrepQuery(root, pattern, {
      path: filePath,
      caseSensitive: true,
      ...(signal === undefined ? {} : { signal }),
    })
    if (isCancelled()) return undefined
    if (found.ok !== true) continue
    const rows = found.matches.filter((match) => match.path === filePath)
    const pick = idePickPaletteDeclaration(rows)
    if (pick !== undefined) return pick.line
  }
  return undefined
}

/** The Search Everywhere dialog. */
function IdePalette({ store, tr, actions, onClose }) {
  // 「所有」 first, the way the editor opens: classes, then symbols, then everything else.
  const [category, setCategory] = useState('all')
  const [query, setQuery] = useState('')
  const [files, setFiles] = useState([])
  const [classes, setClasses] = useState([])
  const [api, setApi] = useState([])
  const [symbols, setSymbols] = useState([])
  const [text, setText] = useState([])
  // 搜索失败要看得见：Windows 上曾经因为拿不到 ripgrep，弹窗只显示「没有匹配项」，
  // 用户以为是没有结果，其实是一条查询都没跑成。
  const [searchError, setSearchError] = useState('')
  const [busy, setBusy] = useState(false)
  const [cursor, setCursor] = useState(0)
  const inputRef = useRef(null)
  // 输入法状态：组词期间的回车只属于输入法（用来提交拼音），不能当成「打开选中
  // 结果」；否则用户一按中英切换，弹窗就被这条结果顶掉了。
  const composingRef = useRef(false)
  const composedAtRef = useRef(0)

  useEffect(() => {
    inputRef.current?.focus()
  }, [])

  // Escape closes the dialog wherever the focus is: after clicking a category
  // tab or a result row the input no longer owns the key.
  useEffect(() => {
    const onKey = (event) => {
      if (event.key !== 'Escape') return
      event.preventDefault()
      onClose()
    }
    globalThis.addEventListener('keydown', onKey, true)
    return () => globalThis.removeEventListener('keydown', onKey, true)
  }, [onClose])

  // Each source is asked only when its tab needs it, so a class query never runs
  // the text sweep. Every answer is dropped if the query changed.
  useEffect(() => {
    const needle = query.trim()
    if (needle === '') {
      setFiles([])
      setClasses([])
      setApi([])
      setSymbols([])
      setText([])
      setBusy(false)
      return undefined
    }
    let cancelled = false
    const controller = new AbortController()
    const signal = controller.signal
    setBusy(true)
    // Never keep the previous query's rows on screen: they read as results of
    // the text that is in the box right now.
    setFiles([])
    setClasses([])
    setApi([])
    setSymbols([])
    setText([])
    setSearchError('')
    const timer = setTimeout(async () => {
      const root = store.getState().rootPath
      const wantsFiles = category === 'all' || category === 'files'
      const wantsClasses = category === 'all' || category === 'class'
      const wantsApi = category === 'all' || category === 'api'
      const wantsSymbols = category === 'all' || category === 'symbol'
      const wantsText = category === 'all' || category === 'text'
      if (wantsFiles || wantsClasses) {
        const { queries, member, params } = idePaletteFileQueries(needle)
        const seen = new Set()
        const matched = []
        for (const query of queries) {
          const found = await store.searchFiles(query, signal)
          if (cancelled) return
          if (found.ok !== true) continue
          for (const match of found.matches) {
            if (seen.has(match.path)) continue
            seen.add(match.path)
            matched.push({ path: match.path, line: undefined })
            if (matched.length >= IDE_PALETTE_FILES) break
          }
          if (matched.length >= IDE_PALETTE_FILES) break
        }
        // `C#member` should land on the member, not merely on its class. The
        // member is looked for inside each candidate file in turn, because a
        // fully-qualified name can resolve to an interface and its implementation.
        if (member !== '' && root !== '') {
          for (const candidate of matched) {
            const line = await ideMemberLine(store, root, candidate.path, member, params, () => cancelled, signal)
            if (cancelled) return
            if (line !== undefined) {
              candidate.line = line
              candidate.member = member
              break
            }
          }
        }
        setFiles(matched)
        setClasses(matched
          .filter((match) => ideIsCodePath(match.path))
          .map((match) => ({
            path: match.path,
            line: match.line,
            name: ideClassName(match.path),
            fqn: match.member === undefined ? ideFqnOf(match.path) : `${ideFqnOf(match.path)}#${match.member}`,
          })))
      }
      if (wantsApi && root !== '') {
        const index = await ideApiIndexFor(store, root, signal)
        if (cancelled) return
        if (index.ok === true) {
          setApi(index.endpoints.filter((endpoint) => ideApiMatches(endpoint, needle)).slice(0, IDE_PALETTE_API))
        } else if (index.error !== 'aborted') {
          setSearchError(index.error)
        }
      }
      if (wantsSymbols && root !== '') {
        const pattern = ideSymbolPattern(needle)
        const found = pattern === ''
          ? { ok: true, matches: [] }
          : await ideGrepQuery(root, pattern, { extensions: IDE_CODE_EXTENSIONS, caseSensitive: true, signal })
        if (cancelled) return
        if (found.ok !== true) {
          ideLogRecord('warn', 'palette', 'symbol search failed', found.error)
          setSearchError(found.error)
        }
        let rows = found.ok === true ? found.matches : []
        // 只在查询真的失败时重试；一个成功的空结果是正常答案，不能再为它
        // 追加两次全仓搜索（输入过程中的零结果非常常见）。
        if (found.ok !== true && pattern !== '') {
          const retry = await ideGrepQuery(root, pattern, { caseSensitive: true, signal })
          if (cancelled) return
          ideLogRecord('warn', 'palette', 'symbol search failed with extensions, retried without', retry.ok === true ? retry.matches.length : retry.error)
          if (retry.ok === true) {
            rows = retry.matches
            if (rows.length > 0) setSearchError('')
          } else {
            setSearchError(retry.error)
          }
          // 最后一次仍失败时才用纯文本命中兜底；成功但不匹配不是故障。
          if (retry.ok !== true) {
            const plain = await ideGrepQuery(root, needle, { signal })
            if (cancelled) return
            if (plain.ok === true) {
              rows = plain.matches
              if (rows.length > 0) setSearchError('')
              ideLogRecord('warn', 'palette', 'symbol search fell back to a plain text query', rows.length)
            } else {
              setSearchError(plain.error)
            }
          }
        }
        const collected = []
        const seen = new Set()
        for (const row of rows) {
          const parsed = ideSymbolOfLine(row.text, needle)
          if (parsed === undefined) continue
          const key = `${row.path}:${row.line}`
          if (seen.has(key)) continue
          seen.add(key)
          collected.push({
            path: row.path,
            line: row.line,
            text: row.text,
            name: parsed.name,
            kind: parsed.kind,
            fqn: ideFqnOf(row.path),
          })
          if (collected.length >= IDE_PALETTE_SYMBOL) break
        }
        setSymbols(collected)
      }
      if (wantsText && root !== '') {
        const found = await ideGrepQuery(root, needle, { signal })
        if (cancelled) return
        if (found.ok !== true) {
          ideLogRecord('warn', 'palette', 'text search failed', found.error)
          setSearchError(found.error)
        }
        const rows = found.ok === true ? found.matches : []
        setText(rows.slice(0, IDE_PALETTE_TEXT))
      }
      if (!cancelled) setBusy(false)
    }, 150)
    return () => {
      cancelled = true
      controller.abort()
      clearTimeout(timer)
    }
  }, [query, category, store])

  const needle = query.trim().toLowerCase()
  const visibleActions = useMemo(
    () => actions
      .map((action) => ({ ...action, label: tr(action.labelKey) }))
      .filter((action) => needle === '' || action.label.toLowerCase().includes(needle)),
    [actions, needle, tr],
  )
  const entries = useMemo(
    () => idePaletteEntries({ category, classes, api, symbols, files, text, actions: visibleActions, query }),
    [category, classes, api, symbols, files, text, visibleActions, query],
  )
  const active = entries.length === 0 ? 0 : Math.min(cursor, entries.length - 1)

  const runEntry = (entry) => {
    store.setPaletteOpen(false)
    if (entry.kind === 'actions') {
      entry.action.run()
      return
    }
    store.openAt(entry.path, entry.line)
  }

  return h('div', {
    className: 'iw-palette-backdrop',
    onMouseDown: onClose,
  }, [
    h('div', { key: 'box', className: 'iw-palette', onMouseDown: (event) => event.stopPropagation() }, [
      h('div', { key: 'drag', className: 'iw-palette-handle', title: tr('paletteDragHint') }),
      h('input', {
        key: 'input',
        ref: inputRef,
        className: 'iw-palette-input',
        type: 'text',
        value: query,
        placeholder: tr('palettePlaceholder'),
        'aria-label': tr('palettePlaceholder'),
        onChange: (event) => {
          setQuery(event.target.value)
          setCursor(0)
        },
        onCompositionStart: () => {
          composingRef.current = true
        },
        onCompositionEnd: () => {
          composingRef.current = false
          composedAtRef.current = Date.now()
        },
        onKeyDown: (event) => {
          // 组词期间整个键盘都属于输入法：方向键在候选窗里挑字，回车把拼音上屏。
          // 弹窗这边一个都不能抢，否则挑字时列表跟着动、上屏时直接跳走。
          if (composingRef.current === true || event.nativeEvent?.isComposing === true || event.keyCode === 229) return
          if (event.key === 'Tab') {
            event.preventDefault()
            const index = IDE_PALETTE_CATEGORIES.indexOf(category)
            const next = IDE_PALETTE_CATEGORIES[(index + 1) % IDE_PALETTE_CATEGORIES.length]
            setCategory(next)
            setCursor(0)
            return
          }
          if (event.key === 'ArrowDown') {
            event.preventDefault()
            setCursor(entries.length === 0 ? 0 : (active + 1) % entries.length)
            return
          }
          if (event.key === 'ArrowUp') {
            event.preventDefault()
            setCursor(entries.length === 0 ? 0 : (active - 1 + entries.length) % entries.length)
            return
          }
          if (event.key === 'Enter') {
            // 组词刚结束的那一拍也可能是输入法在用回车（有的输入法先发
            // compositionend 再发 keydown），别把它当成「打开这一条」。
            if (Date.now() - composedAtRef.current < IDE_PALETTE_IME_SETTLE_MS) return
            event.preventDefault()
            const entry = entries[active]
            if (entry !== undefined) runEntry(entry)
          }
        },
      }),
      h('div', { key: 'tabs', className: 'iw-palette-tabs' },
        IDE_PALETTE_CATEGORIES.map((value) => h('button', {
          key: value,
          type: 'button',
          className: value === category ? 'iw-palette-tab active' : 'iw-palette-tab',
          onClick: () => {
            setCategory(value)
            setCursor(0)
          },
        }, tr(`paletteTab_${value}`)))),
      h('div', { key: 'list', className: 'iw-palette-list' },
        entries.length === 0
          ? h('div', { key: 'empty', className: 'iw-hint' }, busy
            ? tr('paletteBusy')
            : searchError === ''
              ? tr('paletteEmpty')
              : `${tr('paletteSearchFailed')}: ${searchError}`)
          : [
            ...entries.map((entry, index) => h('button', {
              key: entry.key,
              type: 'button',
              className: index === active ? 'iw-palette-row active' : 'iw-palette-row',
              ...ideShortcutTipAttributes(entry.label, entry.kind === 'actions' ? entry.action?.shortcut : undefined, store.getState(), tr),
              onMouseEnter: () => setCursor(index),
              onClick: () => runEntry(entry),
            }, [
              h('span', { key: 'k', className: `iw-palette-kind k-${entry.kind}` }, tr(`paletteKind_${entry.symbolKind ?? entry.kind}`)),
              h('span', { key: 'l', className: 'iw-palette-label' }, entry.label),
              entry.detail === '' ? null : h('span', { key: 'd', className: 'iw-palette-detail' }, entry.detail),
            ])),
            // 部分来源失败时也要说一声：只剩文本结果可能并不是真的没有符号。
            searchError === '' ? null : h('div', {
              key: 'search-error',
              className: 'iw-hint',
            }, `${tr('paletteSearchFailed')}: ${searchError}`),
          ]),
      h('div', { key: 'hint', className: 'iw-palette-hint' }, tr('paletteHint')),
    ]),
  ])
}
