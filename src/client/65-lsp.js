/**
 * Semantic navigation, backed by the Host's LSP seam.
 *
 * DSH exposes exactly four semantic queries on `ctx.lsp` and no protocol escape
 * hatch, so the browser half asks the plugin's own Host route (see `index.js`)
 * for `goToDefinition`, `goToImplementation` and `findReferences`, and gets back
 * workspace-relative paths with 1-based lines.
 *
 * Reference rows carry their source line, which LSP does not send: it is read
 * here, once per distinct file, so the popup can show code instead of a bare
 * coordinate.
 */

/** Resolve the plugin's route against the page base, keeping proxy prefixes. */
function ideLspUrl() {
  const base = typeof document !== 'undefined' && typeof document.baseURI === 'string'
    ? document.baseURI
    : 'http://dsh.internal/'
  return new URL('dsh-ide/lsp', base).href
}

/**
 * Run one query through the Host.
 *
 * @param payload - `{ operation, filePath, workspaceRoot, position }`.
 * @returns the normalized `{ kind, locations | hover }`.
 * @throws an Error whose `code` is the Host's stable failure code.
 */
/**
 * Operations the server answered "not supported" for.
 *
 * A JSON-RPC `-32601` (or a message saying so) will not change within a
 * session; asking again only produces another error banner and another wait
 * before the text fallback.
 */
const ideLspUnsupported = new Set()

/** Whether one error means the server does not implement this operation. */
function ideLspUnsupportedBy(error) {
  const text = `${error?.detail ?? ''} ${error?.message ?? ''}`
  return /-32601|method not found|not supported|unsupported/i.test(text)
}

async function ideLspQuery(payload, signal) {
  // 依赖源码标签是合成路径（`#jar#<全限定名>`）：语言服务只索引工作区里的真实文件，
  // 发过去只会回 `LSP_UNAVAILABLE — no LSP provider handles …`，界面再把它误报成
  // 「代码导航不可用」。这里直接拒绝，让 jar/文本兜底接手，也不打日志（不是故障）。
  if (String(payload?.filePath ?? '').includes('#jar#')) {
    const skipped = new Error('dependency source is outside the language server index')
    skipped.code = 'lsp-jar-source'
    throw skipped
  }
  if (ideLspUnsupported.has(payload?.operation)) {
    const skipped = new Error('operation not supported by the server')
    skipped.code = 'lsp-unsupported'
    throw skipped
  }
  let response
  try {
    response = await fetch(ideLspUrl(), {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(ideSessionBody(payload)),
      signal,
    })
  } catch (error) {
    if (error instanceof Error && error.name === 'AbortError') throw error
    const failure = new Error('network')
    failure.code = 'network'
    throw failure
  }
  const parsed = await response.json().catch(() => null)
  if (parsed === null) {
    const failure = new Error(`HTTP ${response.status}`)
    failure.code = `http-${response.status}`
    throw failure
  }
  if (parsed.ok !== true) {
    const failure = new Error(parsed.error?.code ?? `http-${response.status}`)
    failure.code = parsed.error?.code ?? `http-${response.status}`
    failure.detail = parsed.error?.message ?? ''
    if (ideLspUnsupportedBy(failure) && typeof payload?.operation === 'string') {
      ideLspUnsupported.add(payload.operation)
    }
    ideLogRecord('error', 'lsp', `${payload?.operation ?? 'query'} failed`, {
      code: failure?.code,
      message: failure?.message,
      detail: failure?.detail,
    })
    throw failure
  }
  return parsed.value
}

/** One query addressed to the panel's current workspace. */
function ideLspPayload(store, operation, tabPath, position) {
  const state = store.getState()
  return {
    operation,
    filePath: ideAbs(state.rootPath, tabPath),
    workspaceRoot: state.rootPath,
    position,
  }
}

/**
 * 文本兜底是否适用于这个文件。
 *
 * 访问器推断（`active` → `getActive`/`setActive`/`isActive`）、`implements` 扫描、
 * `类型 名字(` 的声明形状和 jar 查找都是照着 Java 写的。套在 YAML/JSON/CSS/HTML
 * 这类文件上，它们会把别处的同名 Java 成员当成本文件的答案——实测：YAML 里的
 * `spring.profiles.active` 被推成 `isActive(`，调用方弹层跳到了不相干的
 * AfterSaleService.java。非 Java 文件只保留语言服务自己的语义结果。
 */
function ideJavaFallbacksApply(tabPath) {
  // 依赖源码标签是 `#jar#<全限定名>`，没有扩展名；它当然也是 Java 源码，
  // 文本/jar 兜底必须在这类标签里生效。
  if (String(tabPath ?? '').startsWith('#jar#')) return true
  return ideLangOf(tabPath) === 'java'
}

/**
 * Definition first, implementation as the fallback.
 *
 * Ctrl/Cmd+click on an interface method resolves to the interface declaration;
 * asking for the implementation when that yields nothing is what makes the same
 * gesture land in the class the user actually wanted.
 *
 * @returns locations `{ path, line, character }`, best first.
 */
/**
 * Resolve one symbol to its declaration.
 *
 * `goToImplementation` is only a fallback for a **method declaration**: an
 * interface method has no body, so the useful destination is its override. For
 * any other symbol it answers a different question — on a class name it returns
 * every subclass, which is how a double click on `ServiceImpl` inside an
 * `extends` clause used to open a popup with fifty repositories in it, labelled
 * 「声明」.
 *
 * @param options.implementationFallback - whether a bodyless declaration may
 *   resolve to its implementations (methods only).
 */
async function ideLspDefinition(store, tabPath, position, symbolName, timeline, options = {}) {
  // jar 源码没有语义索引（见 ideLspQuery）：跳过查询，下面的访问器/文本兜底接手。
  const jarSource = String(tabPath ?? '').startsWith('#jar#')
  const request = async (operation) => {
    const started = ideNow()
    const result = await ideLspQuery(ideLspPayload(store, operation, tabPath, position))
    timeline?.mark(operation === 'goToDefinition' ? 'lsp' : operation, ideNow() - started)
    // 服务器回答了（哪怕空结果），说明这个语言是接上的；设置页据此显示「已连接」。
    store.setLspKnown(ideLangOf(tabPath), 'ok')
    return result.locations ?? []
  }

  let located = jarSource ? [] : await request('goToDefinition')
  if (!jarSource && located.length === 0 && options.implementationFallback !== false) located = await request('goToImplementation')

  const fieldName = ideJavaFallbacksApply(tabPath) ? ideBeanFieldName(symbolName) : undefined
  // Everything below is bean-accessor work: any other symbol is answered by the
  // one query above, with no file read at all.
  if (fieldName === undefined) return located

  if (located.length === 0) {
    // A Lombok accessor the server cannot resolve has no declaration to follow;
    // the field is still in the open file, so that is the last resort.
    const started = ideNow()
    const lines = await ideFileLines(store, tabPath)
    timeline?.mark('read', ideNow() - started)
    const line = lines === null ? 0 : ideFindFieldLine(lines, fieldName)
    if (line > 0) return [{ path: tabPath, line, character: 0 }]
    // The property may live in another class: `Type::getValue` names it.
    const owned = await ideAccessorOwnerField(store, tabPath, position, fieldName)
    return owned === undefined ? located : [owned]
  }

  if (located.length > 1) return located

  // The server usually resolves a Lombok accessor straight to its field, and
  // reading the destination is cheaper than a second query. Only an accessor
  // that resolved to its own body still needs the field resolved on its behalf.
  const started = ideNow()
  const lines = await ideFileLines(store, located[0].path)
  timeline?.mark('read', ideNow() - started)
  if (lines === null) return located
  // The destination declares the *accessor* (its own name followed by a
  // parameter list) when it did not resolve to the field; a field line carries
  // the property name instead, so the accessor name is what decides this.
  if (!ideLineHasMethodAt(lines[located[0].line - 1], symbolName)) return located
  const field = await ideAccessorField(store, located[0], fieldName, lines, timeline)
  return field === undefined ? located : [field, ...located.slice(1)]
}

/**
 * The class named before `::` on the clicked line, as in `Type::getValue`.
 *
 * A method reference is the one accessor call that states its owner in the
 * source, so a Lombok getter the engine cannot resolve still has somewhere to go.
 */
function ideMethodRefOwner(lineText, column) {
  const before = String(lineText ?? '').slice(0, Math.max(0, column))
  const match = /([A-Z][\w$]*)\s*::\s*[\w$]*$/.exec(before)
  return match === null ? '' : match[1]
}

/**
 * Resolve a Lombok accessor through its owner's source file.
 *
 * Used when the engine returns no declaration and the field is not in the open
 * file: `ExchangeRateInnerResp::getBusinessDate` names the class, so the field is
 * looked up in that class's own file.
 */
async function ideAccessorOwnerField(store, tabPath, position, fieldName) {
  const lines = await ideFileLines(store, tabPath)
  if (lines === null) return undefined
  const owner = ideMethodRefOwner(lines[position.line] ?? '', position.character)
  if (owner === '') return undefined
  const found = await store.searchFiles(`${owner}.java`)
  if (found.ok !== true) return undefined
  const target = found.matches.find((match) => match.path.split('/').pop() === `${owner}.java`)
  if (target === undefined) return undefined
  const ownerLines = await ideFileLines(store, target.path)
  if (ownerLines === null) return undefined
  const line = ideFindFieldLine(ownerLines, fieldName)
  return line > 0 ? { path: target.path, line, character: 0 } : undefined
}

/**
 * The 1-based line of a field declaration for `name`, or `0`.
 *
 * Deliberately strict: the name must be followed by `;` or `=`, so a method
 * returning the same type (`name(`) or a call (`name(arg)`) never matches.
 */
function ideFindFieldLine(lines, name) {
  const pattern = new RegExp(
    '^\\s*(?:(?:private|protected|public|final|static|transient|volatile)\\s+)*'
    + `[\\w$<>\\[\\],.?]+(?:\\s+[\\w$<>\\[\\],.?]+)*\\s+${name}\\s*(?:[;=])`,
  )
  for (let index = 0; index < lines.length; index += 1) {
    if (pattern.test(lines[index])) return index + 1
  }
  return 0
}

/** Whether `word` is followed by a parameter list on that line (a method, not a field). */
function ideLineHasMethodAt(line, word) {
  if (typeof line !== 'string') return false
  const column = ideFindWordColumn(line, word)
  if (column < 0) return false
  let index = column + word.length
  while (index < line.length && (line[index] === ' ' || line[index] === '\t')) index += 1
  return line[index] === '('
}

/**
 * Resolve a bean accessor to the property it reads or writes.
 *
 * The definition of `setSuspendedCount` is the setter's own body, which is not
 * where a Java developer wants to land when following a property. The field name
 * follows from the method name, so this finds that identifier inside the
 * accessor and asks the language server for *its* definition — the field
 * declaration, resolved semantically rather than guessed from the text.
 *
 * @returns the field's location, or `undefined` when the accessor is abstract,
 *   generated, or already resolves to the field itself.
 */
async function ideAccessorField(store, location, fieldName, lines, timeline) {
  if (fieldName === undefined || typeof location?.path !== 'string') return undefined
  if (lines === null || lines === undefined) return undefined
  const from = Math.max(0, location.line - 1)
  const to = Math.min(lines.length, from + 14)
  // `this.<field>` is the unambiguous spelling a setter uses; a bare occurrence
  // could be the parameter of the same name, so it is only the fallback. Either
  // way a column inside the parameter list is skipped.
  const candidates = []
  for (let index = from; index < to; index += 1) {
    const line = lines[index]
    const column = ideFindWordColumn(line, fieldName)
    if (column < 0 || ideInsideParens(line, column)) continue
    const before = line.slice(Math.max(0, column - 5), column)
    candidates.push({ index, column, qualified: /this\.$/.test(before) })
  }
  candidates.sort((left, right) => Number(right.qualified) - Number(left.qualified))
  for (const candidate of candidates) {
    const { index, column } = candidate
    try {
      const started = ideNow()
      const result = await ideLspQuery({
        operation: 'goToDefinition',
        filePath: ideAbs(store.getState().rootPath, location.path),
        workspaceRoot: store.getState().rootPath,
        position: { line: index, character: column },
      })
      timeline?.mark('field', ideNow() - started)
      const field = (result.locations ?? [])[0]
      if (field !== undefined && field.path === location.path && field.line !== location.line) return field
    } catch (error) {
      void error
      return undefined
    }
  }
  return undefined
}

/** A monotonic timestamp, falling back to the clock when `performance` is absent. */
function ideNow() {
  const performance = globalThis.performance
  return performance !== undefined && typeof performance.now === 'function' ? performance.now() : Date.now()
}

/**
 * One interaction's timings.
 *
 * Navigation latency is dominated by round trips, so the useful thing to ship is
 * a measurement: every interaction reports where its milliseconds went, in the
 * banner and the console. Nothing is kept between interactions.
 */
function ideTimeline() {
  const started = ideNow()
  const marks = []
  return {
    mark(label, milliseconds) {
      marks.push([label, Math.round(milliseconds)])
      return milliseconds
    },
    total() {
      return Math.round(ideNow() - started)
    },
    phases() {
      return marks.map(([name, ms]) => `${name} ${ms}ms`).join(' \u00b7 ')
    },
    report(label) {
      const parts = marks.map(([name, ms]) => `${name} ${ms}ms`).join(' \u00b7 ')
      try {
        globalThis.console?.debug?.(`[dsh-ide-window] ${label}: ${parts} \u00b7 total ${Math.round(ideNow() - started)}ms`)
      } catch (error) {
        void error
      }
    },
  }
}

/** How many accessor call sites may be checked before giving up on an anchor. */
const IDE_MAX_ANCHOR_TRIES = 8

/** The property a Java bean accessor works on: `getX`/`setX`/`isX` \u2192 `x`. */
/**
 * The line declaring an annotation attribute, ignoring mentions in comments.
 *
 * Annotation sources often document themselves with `{@link #name()}`, so a naive
 * search lands in the javadoc instead of the declaration.
 *
 * @returns the 0-based index, or -1 when no declaration is found.
 */
function ideAttributeLineIn(lines, attribute) {
  if (!Array.isArray(lines) || typeof attribute !== 'string' || attribute === '') return -1
  const call = new RegExp(`\\b${attribute}\\s*\\(`)
  const declaration = new RegExp(`^\\s*(?:(?:public|protected|private|abstract|default|static|final)\\s+)*[\\w<>\\[\\].?, ]+\\b${attribute}\\s*\\(`)
  let fallback = -1
  for (let index = 0; index < lines.length; index += 1) {
    const line = lines[index]
    if (!call.test(line)) continue
    const trimmed = line.trim()
    if (trimmed.startsWith('*') || trimmed.startsWith('//') || trimmed.startsWith('/*') || trimmed.startsWith('@')) continue
    if (declaration.test(line)) return index
    if (fallback < 0) fallback = index
  }
  return fallback
}

/**
 * The annotation type whose argument list contains `position`, if any.
 *
 * Annotation attributes are written `@Log(name = "x")`, so a click on `name`
 * resolves nothing on its own: the declaration lives in the annotation type, and
 * that type is usually imported from a dependency.
 *
 * @returns the simple type name, or an empty string when the position is not
 * inside an annotation's arguments.
 */
function ideAnnotationTypeAt(lines, position) {
  const line = lines?.[position?.line] ?? ''
  if (line === '') return ''
  // A multi-line annotation puts the type on an earlier line, so look back a
  // little; the stray `)` check below keeps an already-closed annotation out.
  const start = Math.max(0, position.line - 3)
  const text = lines.slice(start, position.line).join('\n') + '\n' + line.slice(0, position.character)
  const matches = [...text.matchAll(/@([A-Z][\w$]*)\s*\(/g)]
  if (matches.length === 0) return ''
  const last = matches[matches.length - 1]
  let depth = 0
  for (const character of text.slice(last.index + last[0].length)) {
    if (character === '(') depth += 1
    else if (character === ')') {
      depth -= 1
      if (depth < 0) return ''
    }
  }
  return last[1]
}

function ideBeanFieldName(name) {
  const match = /^(?:get|set|is)([A-Z][\w$]*)$/.exec(typeof name === 'string' ? name : '')
  if (match === null) return undefined
  return match[1].charAt(0).toLowerCase() + match[1].slice(1)
}

/** Column of one whole-word occurrence, or `-1`. */
function ideFindWordColumn(line, word) {
  const pattern = new RegExp(`(^|[^\\w$])(${word})(?![\\w$])`)
  const match = pattern.exec(line)
  if (match === null) return -1
  return match.index + match[1].length
}

/** Whether a column sits inside a parameter list on that line. */
function ideInsideParens(line, column) {
  let depth = 0
  for (let index = 0; index < column && index < line.length; index += 1) {
    if (line[index] === '(') depth += 1
    else if (line[index] === ')') depth = Math.max(0, depth - 1)
  }
  return depth > 0
}

/** Every line of one workspace file, or `null` when it cannot be read. */
async function ideFileLines(store, path) {
  const state = store.getState()
  if (typeof state.sessionId !== 'string' || state.rootPath === '') return null
  const result = await store.readText(state.sessionId, state.rootPath, path)
  if (!result.ok) return null
  return String(result.value).split('\n')
}

/** Read one line of one file, memoised per call so a popup costs one read per file. */
async function ideLineText(store, path, line, cache) {
  if (cache.has(path)) {
    const lines = cache.get(path)
    if (lines === null) return ''
    return lines[line - 1] ?? ''
  }
  const state = store.getState()
  if (typeof state.sessionId !== 'string') return ''
  const result = await store.readText(state.sessionId, state.rootPath, path)
  if (!result.ok) {
    cache.set(path, null)
    return ''
  }
  const lines = String(result.value).split('\n')
  cache.set(path, lines)
  return lines[line - 1] ?? ''
}

/**
 * Attach each location's source line.
 *
 * LSP answers with a range, not with code, so every row a popup shows is
 * completed here \u2014 one read per distinct file, never one per row.
 */
/**
 * Collapse reference locations to one row per line, keeping the occurrence count.
 *
 * Occurrences are counted (`24 个用法`), the popup lists lines — one row per line
 * reads better, but hiding the extra occurrences would under-report. The row
 * carries `uses` so the list can mark it, while the section title counts
 * occurrences.
 *
 * @param locations - reference locations from the server.
 * @param keyOf - the line identity (`path:line`).
 * @returns the merged rows and the occurrence total.
 */
function ideUsageRows(locations, keyOf) {
  const rows = []
  const index = new Map()
  let total = 0
  for (const location of locations) {
    total += 1
    const key = keyOf(location)
    const at = index.get(key)
    if (at !== undefined) {
      rows[at].uses += 1
      continue
    }
    index.set(key, rows.length)
    rows.push({ ...location, uses: 1 })
  }
  return { rows, total }
}

/** 工作区相对路径 → 用法树里的模块 / 包 / 类。 */
function ideUsageFileParts(path) {
  const parts = String(path ?? '').split('/').filter((part) => part !== '')
  const file = parts[parts.length - 1] ?? ''
  const className = file.endsWith('.java') ? file.slice(0, -'.java'.length) : file
  const srcAt = parts.lastIndexOf('src')
  const module = srcAt > 0 ? parts[0] : ''
  const afterSrc = srcAt >= 0 ? parts.slice(srcAt + 1) : parts.slice(0, -1)
  const javaAt = afterSrc.indexOf('java')
  const dirs = (javaAt >= 0 ? afterSrc.slice(javaAt + 1) : afterSrc).slice(0, -1)
  return { module, package: dirs.join('.'), className }
}

/** `create(OrderCreateReq, OrderSourceEnum)` —— 方法节点的标签。 */
function ideMethodSignatureOf(lines, declarationIndex, name) {
  const label = String(name ?? '')
  const list = Array.isArray(lines) ? lines : []
  const start = Number.isFinite(declarationIndex) ? Math.max(0, declarationIndex) : 0
  const head = String(list[start] ?? '')
  const at = head.indexOf(`${label}(`)
  if (at < 0) return label
  let text = head.slice(at)
  let end = -1
  // 签名可能换行（参数多时）：最多接 8 行，括号配平就停。
  for (let offset = 0; offset < 8 && start + offset < list.length; offset += 1) {
    if (offset > 0) text += ` ${String(list[start + offset] ?? '').trim()}`
    let depth = 0
    end = -1
    for (let index = label.length; index < text.length; index += 1) {
      if (text[index] === '(') depth += 1
      else if (text[index] === ')') {
        depth -= 1
        if (depth === 0) {
          end = index
          break
        }
      }
    }
    if (end >= 0) break
  }
  if (end < 0) return label
  const parts = []
  let current = ''
  let angle = 0
  for (const char of text.slice(label.length + 1, end)) {
    if (char === '<') angle += 1
    if (char === '>') angle = Math.max(0, angle - 1)
    if (char === ',' && angle === 0) {
      parts.push(current)
      current = ''
      continue
    }
    current += char
  }
  parts.push(current)
  const types = parts
    .map((param) => param
      .replace(/@[\w.]+(?:\([^)]*\))?\s*/g, '')
      .replace(/\bfinal\b\s*/g, '')
      .trim())
    .map((param) => {
      const tokens = param.split(/\s+/).filter((token) => token !== '')
      return tokens.length <= 1 ? (tokens[0] ?? '') : tokens.slice(0, -1).join(' ')
    })
    .filter((typeName) => typeName !== '')
  return `${label}(${types.join(', ')})`
}

/**
 * 把用法行折成树：模块 → 包 → 类 → 方法 → 用法。
 *
 * 「查找用法」不是一个平铺列表：同一处代码出现在哪个类、哪个方法里，
 * 是读结果时最要紧的信息。这里只做分组，不递归——调用链的“谁又调用了调用者”
 * 交给再次点击，避免一棵越爬越深的祖先树。
 */
function ideGroupUsageRows(rows, tr) {
  const translate = typeof tr === 'function' ? tr : (key) => key
  const root = { children: [], index: new Map(), count: 0 }
  const ensure = (parent, key, make, amount) => {
    let node = parent.index.get(key)
    if (node === undefined) {
      node = { key, ...make(), children: [], index: new Map(), count: 0 }
      parent.index.set(key, node)
      parent.children.push(node)
    }
    // 计数按出现次数走，和弹层标题的「引用 (23)」同一口径。
    node.count += amount
    return node
  }
  for (const row of rows) {
    const amount = Number(row.uses) || 1
    const module = ensure(root, row.module ?? '', () => ({ kind: 'module', label: row.module === '' ? translate('usagesGroupUnclassified') : row.module }), amount)
    const pkg = ensure(module, `${module.key}/${row.package ?? ''}`, () => ({ kind: 'package', label: row.package === '' ? translate('usagesGroupDefaultPackage') : row.package }), amount)
    const klass = ensure(pkg, `${pkg.key}/${row.path}`, () => ({ kind: 'class', label: row.className ?? '', path: row.path, line: 1 }), amount)
    const method = ensure(klass, `${klass.key}:${row.methodLine ?? 0}`, () => ({
      kind: 'method',
      // 不在方法里的用法（import / 包声明 / 字段）用语言相关的占位名，判定本身
      // 走 `methodScope`——文案换语言不影响分组与过滤。
      label: row.method !== '' ? row.method : translate(ideUsageScopeKey(row.methodScope)),
      path: row.path,
      line: row.methodLine ?? row.line,
    }), amount)
    method.children.push({ key: `${row.path}:${row.line}`, kind: 'usage', path: row.path, line: row.line, snippet: row.snippet, uses: row.uses })
  }
  return root.children
}

/**
 * 用法在文件里的归属：方法之外的行也要能分组（import / 包声明 / 字段块）。
 *
 * 用稳定的英文 id 记归属，界面上再翻成当前语言——早先是直接把 `(导入)` 这种
 * 中文标签写进数据里，英文界面只能跟着显示中文，过滤 import 也靠比字符串。
 */
function ideUsageScopeKey(scope) {
  if (scope === 'import') return 'usagesGroupImport'
  if (scope === 'package') return 'usagesGroupPackage'
  if (scope === 'initializer') return 'usagesGroupInitializer'
  if (scope === 'fields') return 'usagesGroupFields'
  return 'usagesGroupFields'
}

/** 能算「归属」的符号种类：方法、构造器、初始化块、字段/常量（PHP 还有顶层函数）。 */
const IDE_ENCLOSING_KINDS = new Set(['method', 'constructor', 'initializer', 'field', 'function', 'constant'])

/**
 * 包含该行、范围最小的符号（行是 0 基）。
 *
 * 语法树给出的是嵌套范围，取最内层就是「这一行属于谁」——不需要再猜。
 *
 * @param symbols - `flatSymbolsOfSource` 的输出（宿主 `/dsh-ide/symbols`）。
 * @param line - 0 基行号。
 * @returns 命中的符号，或 undefined（顶层、导入、包声明）。
 */
function ideEnclosingSymbolOf(symbols, line) {
  let best
  for (const symbol of Array.isArray(symbols) ? symbols : []) {
    if (symbol === null || typeof symbol !== 'object') continue
    if (!IDE_ENCLOSING_KINDS.has(symbol.kind)) continue
    if (typeof symbol.startLine !== 'number' || typeof symbol.endLine !== 'number') continue
    if (line < symbol.startLine || line > symbol.endLine) continue
    if (best === undefined || (symbol.endLine - symbol.startLine) < (best.endLine - best.startLine)) best = symbol
  }
  return best
}

async function ideWithSnippets(store, locations) {
  const cache = new Map()
  // 每个文件只问一次大纲；同一文件里的多处调用共用这次解析。
  const outlines = new Map()
  const outlineOf = (path) => {
    // 只问有符号解析器的语言；其余保持 null，走文本兜底。
    if (typeof path !== 'string' || !/\.(java|php)$/i.test(path)) return Promise.resolve(null)
    let pending = outlines.get(path)
    if (pending === undefined) {
      pending = ideSymbolsOf(store.getState().rootPath, path)
        .then((answer) => (answer.ok === true ? answer.symbols : null))
        .catch(() => null)
      outlines.set(path, pending)
    }
    return pending
  }
  const rows = []
  for (const location of locations) {
    const snippet = await ideLineText(store, location.path, location.line, cache)
    const lines = cache.get(location.path) ?? []
    // 归属优先问语法树（精确）；服务器太旧（< 0.0.3）或不是 Java 时才退回文本扫描。
    const outline = await outlineOf(location.path)
    const symbol = outline === null ? undefined : ideEnclosingSymbolOf(outline, location.line - 1)
    const declaration = symbol === undefined ? ideEnclosingDeclaration(lines, location.line) : undefined
    const parts = ideUsageFileParts(location.path)
    const text = String(lines[location.line - 1] ?? '').trim()
    // 不在任何方法里的用法（import / 包声明 / 字段）也要有归属，同样单列一行。
    let method = ''
    let methodLine
    // `methodScope` 是归属的稳定标记（'method' / 'import' / 'package' / 'fields'），
    // 界面文案由它翻出来；`method` 只放真实签名，没签名的行留空。
    let methodScope = 'method'
    if (symbol !== undefined) {
      // 范围含注解，跳转要落在名字那一行（语法树给的 selectionLine）。
      methodLine = typeof symbol.selectionLine === 'number' ? symbol.selectionLine + 1 : symbol.startLine + 1
      if (symbol.kind === 'field' || symbol.kind === 'constant') {
        // 字段/常量初始化器里的调用：归属就是它本身，直接显示名字。
        method = symbol.name
      } else if (symbol.kind === 'initializer') {
        methodScope = 'initializer'
      } else {
        method = typeof symbol.detail === 'string' && symbol.detail !== '' ? symbol.detail : symbol.name
      }
    } else if (declaration !== undefined) {
      method = ideMethodSignatureOf(lines, declaration.index, declaration.name)
      methodLine = declaration.index + 1
    } else if (text.startsWith('import ')) {
      methodScope = 'import'
      methodLine = -1
    } else if (text.startsWith('package ')) {
      methodScope = 'package'
      methodLine = -2
    } else {
      methodScope = 'fields'
      methodLine = 0
    }
    rows.push({
      path: location.path,
      line: location.line,
      snippet,
      // 同一行可能有几处引用（`X x = new X()`）：行合并了，次数留着给界面标 ×N。
      uses: location.uses,
      module: parts.module,
      package: parts.package,
      className: parts.className,
      method,
      methodScope,
      methodLine,
    })
  }
  return rows
}

/** Java accessor names a property implies: `docId` → `getDocId`, `setDocId`, `isDocId`. */
function ideAccessorNames(name) {
  const base = typeof name === 'string' ? name : ''
  if (base === '') return []
  const capitalized = base.charAt(0).toUpperCase() + base.slice(1)
  return [`get${capitalized}`, `set${capitalized}`, `is${capitalized}`]
}

/** Files one textual caller search may read while checking receivers. */
const IDE_MAX_TEXTUAL_FILES = 12

/** Escape one identifier for a regular expression. */
function ideRegexEscape(text) {
  return String(text ?? '').replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

/** The property an accessor name implies: `getName` → `name`, `isActive` → `active`. */
function ideAccessorProperty(name) {
  const match = /^(?:get|set|is)([A-Z][\w$]*)$/.exec(String(name ?? ''))
  if (match === null) return ''
  return match[1].charAt(0).toLowerCase() + match[1].slice(1)
}

/** Whether one line declares a type named `name` (`public class Name {`). */
function ideIsTypeDeclaration(text, name) {
  if (typeof text !== 'string' || typeof name !== 'string' || name === '') return false
  const pattern = new RegExp(`^\\s*(?:(?:public|protected|private|static|final|abstract|sealed|non-sealed)\\s+)*(?:class|interface|enum|record|@interface)\\s+${ideRegexEscape(name)}\\b`)
  return pattern.test(text)
}

/** Whether one line declares a field named `name` (`private String name;`). */
function ideIsFieldDeclaration(text, name) {
  if (typeof text !== 'string' || typeof name !== 'string' || name === '') return false
  // `return refundNo;` states a type-like token before the name too; only a
  // declaration starts with modifiers/type and nothing else.
  if (/^(?:return|throw|else|if|for|while|switch|case|yield|assert|System)\b/.test(text.trim())) return false
  const pattern = new RegExp(`^\\s*(?:(?:public|protected|private|static|final|transient|volatile)\\s+)*[A-Za-z_$][\\w$<>\\[\\],.?]*\\s+${ideRegexEscape(name)}\\s*[;=]`)
  return pattern.test(text)
}

/**
 * The receiver a call is made on, including a chain broken across lines.
 *
 * `paymentRecordOrderRelationRepository` on the line above and
 * `.listByPaymentTradeNos(...)` on this one is one expression; reading only the
 * current line loses the receiver and the owner of the method with it.
 */
function ideReceiverOfCall(lines, line, character) {
  const text = String((lines ?? [])[line] ?? '')
  const before = text.slice(0, Math.max(0, character))
  if (before.trim() !== '' && !/^\s*\./.test(text)) return ideReceiverToken(before)
  for (let index = line - 1; index >= 0 && index >= line - 16; index -= 1) {
    const previous = String(lines[index] ?? '').trim()
    if (previous === '') continue
    const match = /([A-Za-z_$][\w$]*)\s*$/.exec(previous)
    if (match !== null) return match[1]
    if (!/[.([,]\s*$/.test(previous)) return ''
  }
  return ''
}

/**
 * The dotted expression a call is made on: `OrderStatusEnum.TO_PURCHASE`.
 *
 * A single identifier is not enough when the receiver is a static call target or
 * an enum constant — the class that owns the method is the leftmost segment.
 */
function ideReceiverChain(lines, line, character) {
  const text = String((lines ?? [])[line] ?? '')
  const before = text.slice(0, Math.max(0, character)).replace(/\s+$/, '')
  const tail = /[A-Za-z0-9_$.]+$/.exec(before.replace(/\($/, ''))
  const sameLine = tail === null ? '' : tail[0].replace(/\.$/, '')
  if (sameLine !== '' && !/^\s*\./.test(text)) return sameLine
  // A chain broken before the dot: the receiver sits on an earlier line.
  for (let index = line - 1; index >= 0 && index >= line - 16; index -= 1) {
    const previous = String(lines[index] ?? '').trim()
    if (previous === '') continue
    const found = /([A-Za-z0-9_$.]+)\s*$/.exec(previous)
    if (found !== null) return found[1].replace(/\.$/, '')
    if (!/[.([,]\s*$/.test(previous)) return ''
  }
  return ''
}

/** Grep pattern for a declaration of `name`: a type token, then the name. */
function ideDeclarationPattern(name) {
  return `[A-Za-z0-9_$<>\\[\\],.?]+\\s+${ideRegexEscape(name)}\\s*\\(`
}

/** Whether one line declares `name` rather than using it. */
function ideTextualIsDeclaration(text, name) {
  if (typeof text !== 'string' || typeof name !== 'string' || name === '') return false
  const use = new RegExp(`\\b${ideRegexEscape(name)}\\s*\\(`)
  if (!use.test(text)) return false
  // A declaration is `<type tokens> name(`. The tokens must be real words:
  // letting `\s` be part of a token made `        helper(` look like
  // `type helper(`, so every indented line counted as a declaration — and the
  // caller sweep then dropped every real call row.
  const declaration = new RegExp(
    `^\\s*(?:(?:public|protected|private|static|final|abstract|synchronized|default|native)\\s+)*[\\w$<>\\[\\],.?]+(?:\\s+[\\w$<>\\[\\],.?]+)*\\s+${ideRegexEscape(name)}\\s*\\(`,
  )
  if (!declaration.test(text)) return false
  // `return helper(` / `new Helper(` have the same shape but are calls.
  return !new RegExp(`\\b(?:return|throw|new|assert|else|case|yield|do|try)\\s+${ideRegexEscape(name)}\\s*\\(`).test(text)
}

/**
 * Whether one reference row is the method's own declaration.
 *
 * `findReferences` answers with declarations too — the contract's signature
 * line, an override in another class — and those are not call sites.
 */
function ideReferenceIsDeclaration(lines, line, name) {
  const text = String((lines ?? [])[line - 1] ?? '')
  return ideTextualIsDeclaration(text, name)
}

/** Whether one line is a call of `name`, rather than its declaration. */
function ideTextualIsCall(text, name) {
  if (typeof text !== 'string' || typeof name !== 'string' || name === '') return false
  const use = new RegExp(`\\b${ideRegexEscape(name)}\\s*\\(`)
  return use.test(text) && !ideTextualIsDeclaration(text, name)
}

/** Whether one call line invokes `name` through a receiver (`obj.name(`). */
function ideTextualIsReceiverCall(text, name) {
  return new RegExp(`\\.\\s*${ideRegexEscape(name)}\\s*\\(`).test(String(text ?? ''))
}

/**
 * Index of the `(` that opens `name(...)` on one line, or `-1`.
 *
 * `indexOf(name)` alone is not enough: the receiver may contain the name
 * (`generateService.generate(`) and a name that is a prefix of another
 * identifier would point at the wrong place.
 */
function ideParenIndex(text, name) {
  const line = String(text ?? '')
  let from = 0
  while (from < line.length) {
    const at = line.indexOf(name, from)
    if (at < 0) return -1
    const before = at === 0 ? '' : line[at - 1]
    const rest = line.slice(at + name.length)
    const indent = rest.length - rest.trimStart().length
    if (!/[\w$]/.test(before) && rest[indent] === '(') return at + name.length + indent
    from = at + name.length
  }
  return -1
}

/**
 * How many arguments (or parameters) sit inside the `(...)` that starts at
 * `line`/`column`.
 *
 * `-1` means "could not read it with confidence" — the list never closes inside
 * a 200-line window, or it holds a comma whose nesting is ambiguous (`<>`,
 * `{}`, a comment). Callers must treat that as unknown, never as zero: the
 * count is what tells overloads apart, and a wrong number would drop a real
 * call edge.
 */
function ideArityAt(lines, line, column) {
  let depth = 0
  let commas = 0
  let content = false
  let started = false
  for (let index = Math.max(0, line); index < lines.length && index <= line + 200; index += 1) {
    const text = String(lines[index] ?? '')
    for (let at = index === line ? Math.max(0, column) : 0; at < text.length; at += 1) {
      const char = text[at]
      if (char === '"' || char === "'") {
        const quote = char
        at += 1
        while (at < text.length && text[at] !== quote) {
          if (text[at] === '\\') at += 1
          at += 1
        }
        if (started && depth === 1) content = true
        continue
      }
      if (char === '/' && (text[at + 1] === '/' || text[at + 1] === '*')) return -1
      if (char === '<' || char === '>' || char === '{' || char === '}') {
        if (started) return -1
        continue
      }
      if (char === '(') {
        depth += 1
        started = true
        continue
      }
      if (char === ')') {
        if (depth === 0) return -1
        depth -= 1
        if (depth === 0 && started) return content ? commas + 1 : 0
        continue
      }
      if (!started || depth !== 1) continue
      if (char === ',') {
        commas += 1
        content = true
        continue
      }
      if (char !== ' ' && char !== '\t') content = true
    }
  }
  return -1
}

/**
 * Text fallback for symbols the engine reports no usages for.
 *
 * Two shapes matter:
 *  - a **method**: search its own name at call sites, and for a non-static one
 *    keep only receiver calls (`service.detail(...)`) — a bare `detail(...)` is
 *    usually a different local helper. The exception is a bare call in the file
 *    that declares the method: a private method cannot be reached from anywhere
 *    else, so there the argument count decides between overloads;
 *  - a **field** (Lombok-style property): the field has no accessor in the
 *    sources and references on it answer only its declaration, so its
 *    `getX`/`setX`/`isX` call sites are the closest thing to usages.
 *
 * The popup labels these rows as text matches; they are never presented as
 * semantic references.
 */
async function ideTextualCallers(store, tabPath, position, symbolName, limit, options = {}) {
  // 这层是照 Java 的调用形状写的，其它语言只认语言服务的结果。
  if (!ideJavaFallbacksApply(tabPath)) return []
  if (typeof symbolName !== 'string' || symbolName === '') return []
  const root = store.getState().rootPath
  if (root === '') return []
  const clicked = `${tabPath}:${position.line + 1}`
  // Files are read once each while checking receivers: a name match in a class
  // that holds something else is not a call of this method.
  const fileCache = new Map()
  const linesOf = async (path) => {
    if (fileCache.has(path)) return fileCache.get(path)
    if (fileCache.size >= IDE_MAX_TEXTUAL_FILES) return undefined
    const result = await store.readText(store.getState().sessionId, root, path).catch(() => undefined)
    const lines = result?.ok === true && typeof result.value === 'string' ? result.value.split('\n') : undefined
    fileCache.set(path, lines)
    return lines
  }
  const receiverBelongsTo = async (path, urlLineIndex, text, name) => {
    const lines = await linesOf(path)
    if (lines === undefined) return false
    const line = lines[urlLineIndex] ?? text
    // The first substring may be another identifier (`statisticsResp`); only the
    // occurrence that is followed by `(` is the call.
    const call = new RegExp(`\\b${ideRegexEscape(name)}\\s*\\(`).exec(line)
    if (call === null) return false
    const receiver = ideReceiverChain(lines, urlLineIndex, call.index).split('.')[0]
    if (receiver === '') return false
    const owners = Array.isArray(options.ownerNames) && options.ownerNames.length > 0 ? options.ownerNames : ['']
    const declared = ideDeclaredType(lines, receiver)
    if (owners.includes('') || owners.includes(declared)) return true
    // `OrderConverter.toDifferenceResp(…)` keeps the class name as the
    // receiver (a static call, or Lombok's @UtilityClass); the class itself is
    // the owner, so the receiver is one.
    return /^[A-Z]/.test(receiver) && owners.includes(receiver)
  }
  /**
   * Whether a bare call in the declaring file has the declaration's arity.
   *
   * `advance(billId, from, to)` and `advance(billId, from, to, a, b)` are two
   * methods behind one name; without this the callers of a private method would
   * include the other overload's calls.
   */
  const arityAgrees = async (path, line, text, name) => {
    const declarationLines = await linesOf(tabPath)
    if (declarationLines === undefined) return true
    const params = ideArityAt(declarationLines, position.line, position.character)
    if (params < 0) return true
    const callLines = await linesOf(path)
    if (callLines === undefined) return true
    const open = ideParenIndex(String(callLines[line - 1] ?? text), name)
    if (open < 0) return true
    const args = ideArityAt(callLines, line - 1, open)
    return args < 0 || args === params
  }
  const collect = async (pattern, names, requireReceiver) => {
    const found = await ideGrepQuery(root, pattern, { caseSensitive: true, extensions: IDE_CODE_EXTENSIONS })
    if (found.ok !== true) return []
    const rows = []
    const seen = new Set()
    for (const match of found.matches) {
      const key = `${match.path}:${match.line}`
      if (key === clicked || seen.has(key)) continue
      // 注释里的 `foo()` 不是调用：整行注释跳过，行尾注释剥掉再匹配。
      if (ideIsCommentLine(match.text)) continue
      const text = String(match.text ?? '')
      const code = ideCodeOnly(text)
      const name = names.find((candidate) => ideTextualIsCall(code, candidate))
      if (name === undefined) continue
      if (requireReceiver && !ideTextualIsReceiverCall(code, name)) {
        // A bare call reaches this method only from the file that declares it;
        // anywhere else the name means that class's own method.
        if (match.path !== tabPath) continue
        if (!(await arityAgrees(match.path, match.line, text, name))) continue
      } else if (requireReceiver && !(await receiverBelongsTo(match.path, match.line - 1, text, name))) {
        continue
      }
      seen.add(key)
      rows.push({ path: match.path, line: match.line, snippet: match.text })
    }
    return rows
  }

  const exact = await collect(`\\b${ideRegexEscape(symbolName)}\\s*\\(`, [symbolName], options.requireReceiver === true)
  if (exact.length > 0) return exact.slice(0, limit)
  // 访问器兜底只给「点的是字段/属性」用，而且必须保持接收者约束：方法名是
  // `value` 时 `getValue(` 是 Mockito 的另一个方法，不是它的调用方（踩过：
  // jar 里 `@interface` 的 `value()` 列出 80 个 `captor.getValue()`）。
  if (options.allowAccessors !== true) return []
  const accessors = ideAccessorNames(symbolName)
  if (accessors.length === 0) return []
  const byAccessor = await collect(`\\b(?:${accessors.map(ideRegexEscape).join('|')})\\s*\\(`, accessors, true)
  return byAccessor.slice(0, limit)
}

/**
 * Textual implementations of an interface method.
 *
 * Used only when the engine answered nothing: find the classes that implement
 * the clicked file's interface, then the declaration of the method inside them.
 */
async function ideTextualImplementations(store, tabPath, sourceLines, symbolName, limit) {
  // `implements` 的文本扫描同样只对 Java 成立。
  if (!ideJavaFallbacksApply(tabPath)) return []
  const root = store.getState().rootPath
  const className = ideClassName(tabPath)
  if (root === '' || className === '' || typeof symbolName !== 'string' || symbolName === '') return []
  // An interface is extended by implementations; an abstract class by
  // subclasses. Either way the override is what a click on the contract wants.
  const isInterface = sourceLines.some((line) => new RegExp(`\\binterface\\s+${ideRegexEscape(className)}\\b`).test(line))
  const isAbstract = !isInterface && sourceLines.some((line) => new RegExp(`\\babstract\\s+class\\s+${ideRegexEscape(className)}\\b`).test(line))
  if (!isInterface && !isAbstract) return []
  const relation = isInterface ? 'implements' : 'extends'
  const typed = await ideGrepQuery(root, `${relation}[^\\n{]*\\b${ideRegexEscape(className)}\\b`, {
    caseSensitive: true,
    extensions: IDE_CODE_EXTENSIONS,
  })
  if (typed.ok !== true) return []
  const rows = []
  const seen = new Set()
  for (const match of typed.matches) {
    const key = match.path
    if (seen.has(key)) continue
    seen.add(key)
    const declared = await ideGrepQuery(root, `\\b${ideRegexEscape(symbolName)}\\s*\\(`, { path: match.path, caseSensitive: true })
    if (declared.ok !== true) continue
    for (const line of declared.matches) {
      if (ideIsCommentLine(line.text)) continue
      if (!ideTextualIsDeclaration(ideCodeOnly(line.text), symbolName)) continue
      rows.push({ path: line.path, line: line.line, snippet: line.text })
      break
    }
    if (rows.length >= limit) break
  }
  return rows
}

/**
 * 依赖源码里的类型/字段引用，只做文本匹配。
 *
 * 语言服务只索引工作区，jar 源码标签没有语义结果；而类型的用法大多不是
 * `名字(` 的形状（注解、`X.class`、泛型参数、`new X`），所以按整词扫一遍工作区，
 * 比一句「没有已知调用点」有用。声明行属于「定义」，这里排除。
 */
async function ideTextualTypeReferences(store, symbolName, limit) {
  const name = String(symbolName ?? '')
  const root = store.getState().rootPath
  if (name === '' || root === '') return []
  // 依赖源码就是 Java 源码：只在 Java 文件里找，别把同名的前端符号也算进来。
  const found = await ideGrepQuery(root, `\\b${ideRegexEscape(name)}\\b`, { caseSensitive: true, extensions: ['java'] })
  if (found.ok !== true) return []
  const rows = []
  const seen = new Set()
  for (const match of found.matches) {
    const key = `${match.path}:${match.line}`
    if (seen.has(key)) continue
    // 注释里的类型名不算引用。
    if (ideIsCommentLine(match.text)) continue
    const code = ideCodeOnly(match.text)
    if (ideIsTypeDeclaration(code, name) || ideIsFieldDeclaration(code, name)) continue
    seen.add(key)
    rows.push({ path: match.path, line: match.line, snippet: match.text })
    if (rows.length >= limit) break
  }
  return rows
}

/**
 * 去掉行内 `//` 之后的注释（字符串里的 `//` 保留）。
 *
 * 文本兜底会把注释里的 `@Xxx`、`foo(` 也当成代码；先剥掉行尾注释，命中判断只
 * 看代码本身。
 */
function ideCodeOnly(text) {
  const source = String(text ?? '')
  let quote = ''
  for (let index = 0; index < source.length; index += 1) {
    const char = source[index]
    if (quote !== '') {
      if (char === '\\') {
        index += 1
        continue
      }
      if (char === quote) quote = ''
      continue
    }
    if (char === '"' || char === "'" || char === '`') {
      quote = char
      continue
    }
    if (char === '/' && source[index + 1] === '/') return source.slice(0, index)
  }
  return source
}

/** 整行是注释 / Javadoc 行（`//`、`/*`、`*`、`<!--`）。 */
function ideIsCommentLine(text) {
  const trimmed = String(text ?? '').trim()
  return trimmed === ''
    || trimmed.startsWith('//')
    || trimmed.startsWith('/*')
    || trimmed.startsWith('*')
    || trimmed.startsWith('<!--')
}

/**
 * 从 `@` 起取出注解的参数区块（跨行、跳过字符串）。
 *
 * @returns `{ text, endLine }`；标记注解（没有括号）时 `text` 为空。
 */
function ideAnnotationBlock(lines, lineIndex, column) {
  const rows = Array.isArray(lines) ? lines : []
  const startRow = String(rows[lineIndex] ?? '')
  let open = -1
  for (let index = Math.max(0, column); index < startRow.length; index += 1) {
    if (startRow[index] === '(') {
      open = index
      break
    }
    if (startRow[index] === '@' && index > column) break
  }
  if (open < 0) return { text: '', endLine: lineIndex }
  let depth = 0
  let quote = ''
  let text = ''
  for (let row = lineIndex; row < rows.length; row += 1) {
    const line = String(rows[row] ?? '')
    const from = row === lineIndex ? open : 0
    for (let index = from; index < line.length; index += 1) {
      const char = line[index]
      if (quote !== '') {
        text += char
        if (char === '\\') {
          text += line[index + 1] ?? ''
          index += 1
          continue
        }
        if (char === quote) quote = ''
        continue
      }
      if (char === '"' || char === "'") {
        quote = char
        text += char
        continue
      }
      if (char === '(') depth += 1
      if (char === ')') depth -= 1
      text += char
      if (depth === 0) return { text, endLine: row }
    }
    text += '\n'
  }
  return { text, endLine: rows.length - 1 }
}

/**
 * 注解参数区块里有没有为 `attribute` 赋值。
 *
 * `value` 允许简写（`@X("…")` / `@X({…})`）：参数里没有 `名字 =` 时就算。
 */
function ideAnnotationSetsAttribute(block, attribute) {
  const text = typeof block === 'string' ? block : ''
  if (text === '' || typeof attribute !== 'string' || attribute === '') return false
  if (new RegExp(`(?:^|[^\\w$])${ideRegexEscape(attribute)}\\s*=`).test(text)) return true
  if (attribute !== 'value') return false
  const inner = text.replace(/^\(/, '').replace(/\)$/, '').trim()
  if (inner === '') return false
  return !/^[A-Za-z_$][\w$]*\s*=/.test(inner)
}

/**
 * 一行是不是 `名字` 的方法声明（`String[] value() default {};`）。
 *
 * 与 30-code 的 `ideIsMethodDeclaration` 同形，但放在这里自用：跨片段的调用在
 * 浏览器里出现过 `xxx is not defined`（同一个 factory 里的声明不保证可见），
 * 65-lsp 只依赖自己文件里的函数。
 */
function ideLineDeclaresMethod(text, name) {
  if (typeof text !== 'string' || typeof name !== 'string' || name === '') return false
  const trimmed = text.trim()
  if (/^(?:return|if|for|while|switch|throw|new|else|case|yield|assert)\b/.test(trimmed)) return false
  const at = text.indexOf(name)
  if (at < 0) return false
  const before = text.slice(0, at).trim()
  if (before === '') return false
  if (/[.=(,+\-*/&|!?:]$/.test(before)) return false
  return /(?:^|\s)[A-Za-z_$][\w$.]*(?:<[^()]*>)?(?:\[\])?$/.test(before)
}

/**
 * 文件里声明的注解类型名（`public @interface X`），没有就是 ''。
 */
function ideAnnotationDeclaredName(lines) {
  for (const text of Array.isArray(lines) ? lines : []) {
    // `@` 是非单词字符，`\b@interface` 在它前面永远不成立；用「行首或空白」锚定。
    const match = /(?:^|\s)@interface\s+([A-Z][\w$]*)/.exec(String(text ?? ''))
    if (match !== null) return match[1]
  }
  return ''
}

/**
 * 注解属性的「用法」：工作区里哪些地方用了这个注解。
 *
 * 注解属性（`@interface X { String[] value(); }`）不是被调用的方法，按方法名找
 * `value(` 只会撞上不相干的同名方法（踩过：Mockito 的 `captor.getValue()` 被当成
 * `@EnableFeignClients` 的调用方）。注解的使用点才是读者要的答案，按注解名找。
 */
async function ideTextualAnnotationUses(store, tabPath, lines, position, symbolName, limit) {
  if (!ideJavaFallbacksApply(tabPath)) return []
  const annotation = ideAnnotationDeclaredName(lines)
  if (annotation === '') return []
  // 只在「点的是这个注解的成员方法」时启用：文件里其它方法不归注解管。
  // 声明形状在这里就地判断：65-lsp 不反向依赖 30-code 的组件内 helper。
  if (!ideLineDeclaresMethod(String(lines?.[position?.line] ?? ''), symbolName)) return []
  const root = store.getState().rootPath
  if (root === '') return []
  const found = await ideGrepQuery(root, `@(?:[\\w$]+\\.)*${ideRegexEscape(annotation)}\\b`, {
    caseSensitive: true,
    extensions: ['java'],
  })
  if (found.ok !== true) return []
  const fileCache = new Map()
  const linesOf = async (path) => {
    if (fileCache.has(path)) return fileCache.get(path)
    if (fileCache.size >= IDE_MAX_TEXTUAL_FILES) return undefined
    const result = await store.readText(store.getState().sessionId, root, path).catch(() => undefined)
    const text = result?.ok === true && typeof result.value === 'string' ? result.value : undefined
    const rows = text === undefined ? undefined : text.split('\n')
    fileCache.set(path, rows)
    return rows
  }
  const rows = []
  const seen = new Set()
  for (const match of found.matches) {
    if (ideIsCommentLine(match.text)) continue
    if (/^\s*(?:(?:public|protected|private|static|final|abstract)\s+)*@interface\b/.test(String(match.text ?? ''))) continue
    const fileLines = await linesOf(match.path)
    if (fileLines === undefined) continue
    const rowIndex = Math.max(0, Number(match.line) - 1)
    // grep 回的是 trim 过的行；列号必须按原行算，否则缩进里的方法上的注解
    // 会从错误的位置开始扫（踩过：缩进 4 格的 `@OperateLog(` 找不到参数区块）。
    const rawLine = String(fileLines[rowIndex] ?? '')
    const column = Math.max(0, rawLine.indexOf('@'))
    const block = ideAnnotationBlock(fileLines, rowIndex, column)
    // 这个属性没在这个注解里赋值：不是它的用法（踩过：点 `bizNo` 列出所有
    // `@OperateLog(operateType = …)`，用户一眼就看出不对）。
    if (!ideAnnotationSetsAttribute(block.text, symbolName)) continue
    // 落点尽量是属性赋值那一行；`value` 简写就落在注解行。
    let at = rowIndex
    for (let line = rowIndex; line <= block.endLine; line += 1) {
      if (new RegExp(`(?:^|[^\\w$])${ideRegexEscape(symbolName)}\\s*=`).test(ideCodeOnly(String(fileLines[line] ?? '')))) {
        at = line
        break
      }
    }
    const key = `${match.path}:${at + 1}`
    if (seen.has(key)) continue
    seen.add(key)
    rows.push({ path: match.path, line: at + 1, snippet: String(fileLines[at] ?? match.text) })
    if (rows.length >= limit) break
  }
  return rows
}

/**
 * Semantic references for a property, anchored at one of its accessor call sites.
 *
 * The engine will not attribute accessor usages to the field itself — asking for
 * references *at the field* answers only its declaration. Asking at a call site
 * of `getX`/`setX`/`isX` does return every usage, semantically. So one text
 * search is used only to find that anchor; the result set is the engine's.
 *
 * @returns locations from the engine, empty when no accessor call exists.
 */
async function ideAccessorReferences(store, tabPath, position, symbolName, timeline) {
  // `active` → `isActive(` 是 Java bean 的推断，别处没有这层对应关系。
  if (!ideJavaFallbacksApply(tabPath)) return []
  const names = ideAccessorNames(symbolName)
  if (names.length === 0) return []
  const root = store.getState().rootPath
  if (root === '') return []
  const pattern = `\\b(?:${names.join('|')})\\s*\\(`
  const found = await ideGrepQuery(root, pattern, { caseSensitive: true })
  if (found.ok !== true) return []
  const clicked = `${tabPath}:${position.line + 1}`

  // A candidate call site only counts as an anchor when the engine resolves it
  // back to the field that was clicked. Without this check the first `getDocId(`
  // in the workspace wins, which may belong to an unrelated class and returns
  // that symbol's references — visibly wrong results.
  let anchor
  let anchorCharacter = 0
  let tried = 0
  for (const match of found.matches) {
    if (`${match.path}:${match.line}` === clicked) continue
    if (tried >= IDE_MAX_ANCHOR_TRIES) break
    tried += 1
    const name = names.find((candidate) => String(match.text).includes(candidate))
    if (name === undefined) continue
    const character = Math.max(0, String(match.text).indexOf(name))
    const started = ideNow()
    const definition = await ideLspQuery({
      operation: 'goToDefinition',
      filePath: ideAbs(root, match.path),
      workspaceRoot: root,
      position: { line: match.line - 1, character },
    }).catch(() => ({ locations: [] }))
    timeline?.mark('bind', ideNow() - started)
    const located = (definition.locations ?? [])[0]
    if (located === undefined) continue
    if (`${located.path}:${located.line}` !== clicked) continue
    anchor = match
    anchorCharacter = character
    break
  }
  if (anchor === undefined) return []

  const started = ideNow()
  const result = await ideLspQuery({
    operation: 'findReferences',
    filePath: ideAbs(root, anchor.path),
    workspaceRoot: root,
    position: { line: anchor.line - 1, character: anchorCharacter },
  }).catch(() => ({ locations: [] }))
  timeline?.mark('refs', ideNow() - started)
  return result.locations ?? []
}

/** `LSP_SERVER_ERROR — textDocument/references: Method not found (-32601)`. */
function ideLspFailureText(failure) {
  if (failure === undefined || failure === null) return ''
  const code = typeof failure.code === 'string' ? failure.code : 'lsp-failed'
  const operation = typeof failure.operation === 'string' ? `${failure.operation}: ` : ''
  const detail = typeof failure.detail === 'string' && failure.detail !== '' ? ` — ${failure.detail}` : ''
  return `${code}${detail === '' ? '' : `${detail}`}${operation === '' ? '' : ` (${operation.replace(/: $/, '')})`}`
}

/** One location's identity, for set arithmetic between queries. */
function ideLocationKey(location) {
  return `${location.path}:${location.line}`
}

/**
 * Everything the popup needs for one symbol: its implementations and its callers.
 *
 * `findReferences` always includes declarations, so they are removed here — the
 * rows this returns are the places that *use* the symbol, while implementations
 * are the places that *fulfil* it. Both lists are deduplicated against the
 * declaration itself, which is where Ctrl/Cmd+click goes instead.
 *
 * @returns `{ implementations, callers }`, each a list of `{ path, line, snippet }`.
 */
async function ideLspBrowse(store, tabPath, position, limits, timeline, onPartial, symbolName) {
  const failures = []
  // jar 源码标签没有语义索引：三连查询只会换来三个 LSP_UNAVAILABLE，弹层再把
  // 它当成「服务器没接上」。跳过语义查询，直接走文本匹配。
  const jarSource = String(tabPath ?? '').startsWith('#jar#')
  const run = async (operation, label) => {
    const started = ideNow()
    const result = await ideLspQuery(ideLspPayload(store, operation, tabPath, position))
      .then((value) => {
        store.setLspKnown(ideLangOf(tabPath), 'ok')
        return value.locations ?? []
      })
      .catch((error) => {
        // The server states why; the banner is the only place that reason can
        // reach the reader, so keep the first one verbatim.
        failures.push({
          operation,
          code: typeof error?.code === 'string' ? error.code : 'lsp-failed',
          detail: String(error?.detail ?? '').slice(0, 160),
        })
        return []
      })
    timeline?.mark(label, ideNow() - started)
    return result
  }

  // Serialised by the provider, so each query is measured on its own: the point
  // is to publish the first section as soon as it exists instead of holding the
  // whole answer until the slowest query returns.
  const declarations = jarSource ? [] : await run('goToDefinition', 'def')
  const implementations = jarSource ? [] : await run('goToImplementation', 'impl')
  // The clicked line says what kind of symbol this is: a method is followed by
  // `(`, and `static` says whether a bare call may reach it.
  const sourceLines = await store.readLines(tabPath)
  // 后面的访问器推断与文本扫描只对 Java 成立，配置类文件跳过它们。
  const javaFallbacks = ideJavaFallbacksApply(tabPath)
  const clickedLine = String(sourceLines[position.line] ?? '')
  // The column points at the symbol itself, so what follows the name says
  // whether this is a method (a `(` next) or a field.
  const afterName = clickedLine.slice(position.character + String(symbolName ?? '').length)
  const isMethod = afterName.trimStart().startsWith('(')
  const isStatic = /\bstatic\b/.test(clickedLine)
  // A caller may hold the interface type while this file is the implementation.
  const ownerNames = [ideClassName(tabPath), ...ideContractNames(sourceLines)].filter((name) => name !== '')

  const declared = new Set(declarations.map(ideLocationKey))
  const implemented = new Set(implementations.map(ideLocationKey))
  const clicked = `${tabPath}:${position.line + 1}`

  const implRows = []
  const seenImpl = new Set()
  for (const location of implementations) {
    const key = ideLocationKey(location)
    if (declared.has(key) || seenImpl.has(key)) continue
    seenImpl.add(key)
    implRows.push(location)
  }

  const partial = {
    implementations: await ideWithSnippets(store, implRows.slice(0, limits.implementations)),
    callers: [],
    declaration: [],
  }
  // First paint: implementations are what a click on a contract is really about.
  if (onPartial !== undefined) onPartial(partial)

  const references = jarSource ? [] : await run('findReferences', 'refs')
  // The popup has the same blind spot as the counter: a caller holding the
  // interface never appears among the implementation's references.
  if (javaFallbacks && typeof symbolName === 'string' && symbolName !== '') {
    const contract = await ideContractReferences(store, tabPath, sourceLines, symbolName)
    const known = new Set(references.map(ideLocationKey))
    for (const location of contract) {
      const key = ideLocationKey(location)
      if (known.has(key)) continue
      known.add(key)
      references.push(location)
    }
  }

  // Reading the files that own the references lets a declaration that came
  // through the contract merge (the interface's own signature) be dropped: it
  // is the method, not a caller of it.
  const referenceLines = new Map()
  const linesOfReference = async (path) => {
    let pending = referenceLines.get(path)
    if (pending === undefined) {
      pending = Promise.resolve(store.readLines(path)).then((lines) => (Array.isArray(lines) ? lines : [])).catch(() => [])
      referenceLines.set(path, pending)
    }
    return pending
  }
  const filteredReferences = []
  for (const location of references) {
    const key = ideLocationKey(location)
    if (key === clicked || declared.has(key) || implemented.has(key)) continue
    if (typeof symbolName === 'string' && symbolName !== '' && typeof location?.path === 'string' && typeof location?.line === 'number') {
      const lines = await linesOfReference(location.path)
      if (ideReferenceIsDeclaration(lines, location.line, symbolName)) continue
    }
    filteredReferences.push(location)
  }
  // 行合并、次数另算：标题按「出现次数」，列表按行。
  const { rows: callerRows, total: callerUses } = ideUsageRows(filteredReferences, ideLocationKey)

  // A field or an enum constant is often declared and referenced in one place
  // only; when nothing is left after removing the declaration, the declaration
  // itself is still the useful answer.
  const needsDeclaration = implRows.length === 0 && callerRows.length === 0
  const declarationRows = needsDeclaration
    ? declarations.filter((location) => ideLocationKey(location) !== clicked)
    : []

  const callers = await ideWithSnippets(store, callerRows.slice(0, limits.callers))
  if (implRows.length === 0 && callers.length === 0) {
    // The engine answers for the accessor even though it answers nothing for the
    // field, so this branch still produces semantic callers. It only makes sense
    // for a field: `detail` and `getDetail` are different methods.
    const anchored = javaFallbacks && !isMethod
      ? await ideAccessorReferences(store, tabPath, position, symbolName, timeline)
      : []
    const anchoredRows = []
    const seenAnchored = new Set()
    for (const location of anchored) {
      const key = ideLocationKey(location)
      if (key === clicked || seenAnchored.has(key)) continue
      seenAnchored.add(key)
      anchoredRows.push(location)
      if (anchoredRows.length >= limits.callers) break
    }
    if (anchoredRows.length > 0) {
      return {
        implementations: partial.implementations,
        callers: await ideWithSnippets(store, anchoredRows),
        declaration: [],
        textual: [],
      }
    }
    // jar 里的注解属性（`@interface X { String[] value(); }`）不是被调用的方法：
    // 用点是工作区里的 `@X(...)`，按注解名找比按方法名找准确。
    const annotationUses = jarSource && isMethod
      ? await ideTextualAnnotationUses(store, tabPath, sourceLines, position, symbolName, limits.callers)
      : []
    // 依赖源码里的类型没有 `名字(` 这种调用形状：按整词扫工作区（注解、`X.class`、
    // 泛型参数都算引用），方法仍然走调用方规则。
    const textual = javaFallbacks
      ? (jarSource && !isMethod
        ? await ideTextualTypeReferences(store, symbolName, limits.callers)
        : annotationUses.length > 0
          ? annotationUses
          : await ideTextualCallers(store, tabPath, position, symbolName, limits.callers, {
            // A non-static method is reached through a receiver; a bare same-name call
            // is usually a different local helper, and a receiver of another declared
            // type is a different method with the same name.
            requireReceiver: isMethod && !isStatic,
            // 访问器兜底只对字段成立：方法叫 `value` 不等于 `getValue(` 是它的调用方。
            allowAccessors: !isMethod,
            ownerNames,
          }))
      : []
    const implementationsText = javaFallbacks
      ? await ideTextualImplementations(store, tabPath, sourceLines, symbolName, limits.implementations)
      : []
    if (textual.length > 0 || implementationsText.length > 0) {
      return {
        implementations: partial.implementations,
        implementationsText,
        callers: [],
        declaration: [],
        textual,
        // 注解用法回答的是「哪儿用了这个注解」，标题按「引用」读。
        isMethod: annotationUses.length > 0 ? false : isMethod,
        failed: '',
      }
    }
  }
  return {
    implementations: partial.implementations,
    implementationsText: [],
    callers,
    callerUses,
    isMethod,
    declaration: await ideWithSnippets(store, declarationRows.slice(0, 1)),
    textual: [],
    // Every query failing is a server problem, not "no usages": the popup must
    // not tell the reader the symbol is unused when nothing answered.
    failed: failures.length === 3 ? ideLspFailureText(failures[0]) : '',
  }
}

/**
 * The identifier the clicked accessor is called on, from the text before it.
 *
 * Handles both `older.` and a chained receiver such as `captor.getValue().`,
 * where the interesting name sits before the closing parenthesis.
 */
function ideReceiverToken(before) {
  const text = String(before ?? '').replace(/\s+$/, '')
  if (!text.endsWith('.')) return ''
  const head = text.slice(0, -1).replace(/\s+$/, '')
  if (head.endsWith(')')) {
    let depth = 0
    for (let index = head.length - 1; index >= 0; index -= 1) {
      if (head[index] === ')') depth += 1
      else if (head[index] === '(') {
        depth -= 1
        if (depth === 0) {
          const name = /([A-Za-z_$][\w$]*)\s*$/.exec(head.slice(0, index))
          return name === null ? '' : name[1]
        }
      }
    }
    return ''
  }
  const name = /([A-Za-z_$][\w$]*)$/.exec(head)
  return name === null ? '' : name[1]
}

/**
 * The declared type of a local variable, from the open file's own source.
 *
 * `ExchangeRateInnerResp older = ...` is enough to know what `older.getX()`
 * returns without asking the engine anything.
 */
function ideDeclaredType(lines, name) {
  // `private final Type field;` is how a controller holds its service; the
  // modifiers must not stop the declaration from being recognised.
  const pattern = new RegExp(`^\\s*(?:(?:public|protected|private|static|final|transient|volatile)\\s+)*([A-Z][\\w$]*(?:<[^;=]*>)?)\\s+${name}\\s*[;=,)]`)
  for (const text of lines) {
    const match = pattern.exec(text)
    if (match !== null) return match[1].replace(/<.*$/, '')
  }
  return ''
}

/**
 * The declared type of a **method parameter** anywhere in the file.
 *
 * `ideDeclaredType` only reads fields and locals at the start of a line; a click
 * inside a jar source often lands on a call on a parameter
 * (`registerBeanDefinitions(AnnotationMetadata importingClassMetadata, …)` →
 * `importingClassMetadata.getAnnotationAttributes(…)`), and that type is still
 * written down in the signature.
 */
function ideParameterTypeOf(lines, name) {
  if (typeof name !== 'string' || name === '') return ''
  const pattern = new RegExp(`\\b([A-Z][\\w$]*(?:<[^()]*>)?)\\s+${ideRegexEscape(name)}\\s*[,)]`)
  for (const text of Array.isArray(lines) ? lines : []) {
    const match = pattern.exec(String(text ?? ''))
    if (match !== null) return match[1].replace(/<.*$/, '')
  }
  return ''
}

/**
 * The object a chained call hangs off, e.g. `captor` in `captor.getValue()`.
 *
 * The generic-argument trick needs the *variable*, not the method name: the
 * declaration that states `<ExchangeRateInnerQuery>` declares `captor`.
 */
function ideChainBase(before, methodName) {
  if (methodName === '') return ''
  const pattern = new RegExp(`([A-Za-z_$][\\w$]*)\\s*\\.\\s*${methodName}\\s*\\([^()]*\\)\\s*\\.\\s*$`)
  const match = pattern.exec(String(before ?? ''))
  return match === null ? '' : match[1]
}

/**
 * The first generic type argument of a local declaration, e.g. the `T` in
 * `ArgumentCaptor<T> captor = ...`.
 *
 * A chained receiver such as `captor.getValue().getX()` returns that argument, so
 * this resolves the case without asking the engine.
 */
function ideGenericArgument(lines, name) {
  // The type may be package-qualified (`org.mockito.ArgumentCaptor<T>`), so the
  // leading segments are allowed to be lowercase and the last one must be a type.
  const declaration = new RegExp(`^\\s*(?:final\\s+)?(?:[a-z][\\w$]*\\.)*[A-Z][\\w$]*\\s*<\\s*([A-Z][\\w$]*)\\s*[,>]`)
  const binding = new RegExp(`\\b${name}\\s*[;=,)]`)
  for (const text of lines) {
    if (!binding.test(text)) continue
    const match = declaration.exec(text)
    if (match !== null) return match[1]
  }
  return ''
}

/**
 * Query `hover` and return its text, for resolving a receiver's type.
 *
 * The engine answers a method call with its signature, whose first type name is
 * the value type; a receiver the engine cannot describe yields `''`.
 */
async function ideLspHoverText(store, tabPath, position) {
  let result
  try {
    result = await ideLspQuery(ideLspPayload(store, 'hover', tabPath, position))
  } catch (error) {
    void error
    return ''
  }
  const hover = result?.hover
  if (hover === undefined || hover === null) return ''
  const contents = hover.contents
  if (typeof contents === 'string') return contents
  if (typeof contents?.value === 'string') return contents.value
  if (Array.isArray(contents)) {
    return contents.map((entry) => (typeof entry === 'string' ? entry : entry?.value ?? '')).join('\n')
  }
  return ''
}
