/*
 * The call chain of one method, as a tree.
 *
 * LSP answers "who references this symbol"; walking that answer upward — and
 * resolving each call site to the method that contains it — is what produces the
 * chain from an entry point down to the clicked method. Every node carries the
 * location of its declaration, so a click in the popup is an ordinary jump.
 *
 * The walk has no depth limit: it keeps climbing level by level until a level
 * finds no caller at all. A branch stops early only for recursion — a caller
 * that already sits on the same path — so "the chain ends here" means the
 * entry point really was reached. The two limits below bound rows, not hops.
 */

const IDE_CHAIN_NODES = 160
const IDE_CHAIN_CHILDREN = 6

/**
 * JS/TS 的函数声明扫描。
 *
 * 通用的 `ideDeclarations` 认的是 Java 的 `返回类型 名字(` 形状，JS 的
 * `function name(`、`const name = (...) =>`、类方法都认不出来，导致引用位置
 * 归属不到调用方方法。这里按 JS/TS 的形状补一份，只给调用链用。
 */
function ideJsDeclarations(lines, from, to) {
  const list = Array.isArray(lines) ? lines : []
  const start = Math.max(0, Number(from) || 0)
  const last = Math.min(Number.isFinite(to) ? Number(to) : list.length, list.length)
  if (last <= start) return []
  const code = ideChainCodeLines(list, start, last - 1)
  const found = []
  for (let offset = 0; offset < code.length; offset += 1) {
    const text = code[offset]
    if (text.trim() === '' || text.trim().startsWith('*')) continue
    let name = ''
    let match = /^\s*(?:export\s+)?(?:default\s+)?(?:async\s+)?function\s*\*?\s*([A-Za-z_$][\w$]*)\s*\(/.exec(text)
    if (match !== null) name = match[1]
    if (name === '') {
      match = /^\s*(?:export\s+)?(?:const|let|var)\s+([A-Za-z_$][\w$]*)\s*=\s*(?:async\s+)?(?:function\b|(?:\([^)]*\)|[A-Za-z_$][\w$]*)\s*=>)/.exec(text)
      if (match !== null) name = match[1]
    }
    if (name === '') {
      match = /^\s*(?:(?:static|async|get|set|public|private|protected|readonly)\s+)*(?:#)?([A-Za-z_$][\w$]*)\s*\([^)]*\)/.exec(text)
      if (match !== null && !IDE_CHAIN_CALL_WORDS.has(match[1])) {
        const after = text.slice(match[0].length)
        const braceAt = after.indexOf(String.fromCharCode(123))
        const between = braceAt < 0 ? '' : after.slice(0, braceAt).trim()
        if (braceAt >= 0 && (between === '' || between.startsWith(':'))) name = match[1]
      }
    }
    if (name === '') continue
    found.push({ index: start + offset, name, column: text.indexOf(name) })
  }
  return found
}

/**
 * Language adapters for the call chain.
 *
 * The shared walk (LSP lookup, recursion guard, tree building) never branches
 * on the language. It asks the adapter returned for a path: how to enumerate
 * declarations, find the declaration above a line, decide whether a line is a
 * declaration, and filter call-site candidates. A specific language adapter
 * wins; languages without one use the generic adapter.
 */
function ideChainGenericAdapter() {
  return {
    name: 'generic',
    declarations(lines, from, to) {
      return ideDeclarations(lines, from, to)
    },
    enclosing(lines, line) {
      const declarations = ideDeclarations(lines, 0, Math.max(0, line - 1))
      return declarations.length === 0 ? undefined : declarations[declarations.length - 1]
    },
    isDeclarationLine(lines, line, name = '') {
      const declarations = ideDeclarations(lines, line - 1, line)
      return name === '' ? declarations.length > 0 : declarations.some((entry) => entry.name === name)
    },
    callSites(lines, from, to) {
      return ideChainCallSites(lines, from, to)
    },
    ignorePropertyAccessor() {
      return false
    },
  }
}

function ideChainJavaAdapter() {
  const adapter = ideChainGenericAdapter()
  adapter.name = 'java'
  adapter.ignorePropertyAccessor = (name) => /^(?:get|set)[A-Z][\w$]*$/.test(String(name ?? ''))
  return adapter
}

function ideChainJsAdapter() {
  return {
    name: 'js',
    declarations(lines, from, to) {
      return ideJsDeclarations(lines, from, to)
    },
    enclosing(lines, line) {
      const declarations = ideJsDeclarations(lines, 0, Math.max(0, line - 1))
      return declarations.length === 0 ? undefined : declarations[declarations.length - 1]
    },
    isDeclarationLine(lines, line, name = '') {
      const declarations = ideJsDeclarations(lines, line - 1, line)
      return name === '' ? declarations.length > 0 : declarations.some((entry) => entry.name === name)
    },
    callSites(lines, from, to) {
      return ideChainJsCallSites(lines, from, to)
    },
    ignorePropertyAccessor() {
      return false
    },
  }
}

/** 有具体语言适配就用具体适配，否则用通用适配。 */
function ideChainLanguageAdapterOf(path) {
  const lang = ideLangOf(path)
  if (lang === 'js' || lang === 'ts') return ideChainJsAdapter()
  if (ideJavaFallbacksApply(path)) return ideChainJavaAdapter()
  return ideChainGenericAdapter()
}

/** The last declaration strictly above `line` (1-based) in one file. */
function ideEnclosingDeclaration(lines, line, path = '') {
  return ideChainLanguageAdapterOf(path).enclosing(lines, line)
}

/** Interface simple names one class declaration implements. */
function ideContractNames(lines) {
  for (const line of lines) {
    const at = line.indexOf('implements')
    if (at < 0 || !/\b(?:class|enum|record)\b/.test(line)) continue
    const tail = line.slice(at + 'implements'.length)
    const cut = tail.indexOf('{')
    return tail.slice(0, cut < 0 ? tail.length : cut)
      .split(',')
      .map((part) => part.trim().split(/[<.\s]/)[0])
      .filter((part) => part !== '')
  }
  return []
}

/** Workspace + interface simple name → the workspace files that declare it. */
const ideInterfacePaths = new Map()
const IDE_INTERFACE_CACHE_LIMIT = 200

/** Resolve one interface's declaration files (a name is unique in a workspace). */
async function ideInterfacePathsOf(root, name) {
  if (typeof root !== 'string' || root === '' || typeof name !== 'string' || name === '') return []
  const key = `${root}|${name}`
  let pending = ideInterfacePaths.get(key)
  if (pending === undefined) {
    pending = ideGrepQuery(root, `\\binterface\\s+${name}\\b`, { extensions: IDE_CODE_EXTENSIONS, caseSensitive: true })
      .then((answer) => {
        if (answer.ok !== true) {
          ideInterfacePaths.delete(key)
          return []
        }
        return answer.matches
      })
      .catch(() => {
        ideInterfacePaths.delete(key)
        return []
      })
    ideInterfacePaths.set(key, pending)
    while (ideInterfacePaths.size > IDE_INTERFACE_CACHE_LIMIT) {
      const oldest = ideInterfacePaths.keys().next()
      if (oldest.done === true) break
      ideInterfacePaths.delete(oldest.value)
    }
  }
  const matches = await pending
  return matches.filter((match) => typeof match?.path === 'string').map((match) => match.path)
}

/**
 * Call sites that reach a method through its contract.
 *
 * A caller holding the interface type (`OrderGenerateService service;`)
 * resolves to the interface declaration; the implementation's own references
 * never mention it. Reading the `implements` clause, finding the same method in
 * the interface and asking *there* is what reunites the two halves.
 *
 * @returns `{ path, line }[]`, empty when the class overrides no such method.
 */
async function ideContractReferences(store, path, lines, name) {
  // `implements` scanning is Java-specific; never feed another language into it.
  if (!ideJavaFallbacksApply(path)) return []
  const root = store.getState().rootPath
  if (root === '' || typeof name !== 'string' || name === '') return []
  const contracts = ideContractNames(lines)
  if (contracts.length === 0) return []
  const found = []
  for (const contractName of contracts) {
    for (const contractPath of await ideInterfacePathsOf(root, contractName)) {
      const contractLines = await store.readLines(contractPath)
      const declaration = ideDeclarations(contractLines, 0, contractLines.length)
        .find((entry) => entry.name === name)
      if (declaration === undefined) continue
      const answer = await ideLspQuery({
        operation: 'findReferences',
        filePath: ideAbs(root, contractPath),
        workspaceRoot: root,
        position: { line: declaration.index, character: declaration.column },
      }).catch(() => undefined)
      if (Array.isArray(answer?.locations)) found.push(...answer.locations)
    }
  }
  return found
}

/** Whether a reference line declares a method instead of calling one. */
function ideChainDeclaresAt(lines, line, path = '', name = '') {
  return ideChainLanguageAdapterOf(path).isDeclarationLine(lines, line, name)
}


/**
 * Turn the caller tree into the tree the popup shows.
 *
 * The caller tree points down at callers; people read a chain the other way —
 * the entry on top, the clicked method at the bottom, every arrow going
 * "this one calls the one below it".
 *
 * Each entry-to-target route is one branch. Branches are then merged into a
 * prefix trie: two routes that start at the same method share that prefix
 * instead of drawing it twice. Only the prefix is shared — the tails stay per
 * route — so a diamond in the call graph can never cross-link two routes into
 * paths that do not exist (the earlier "merge every node by declaration" did
 * exactly that and turned 37 nodes into 587 rows).
 */
function ideChainInverted(tree) {
  const keyOf = (node) => (typeof node.path === 'string' ? `${node.path}:${node.line}` : `name:${node.name}`)
  const parentOf = new Map()
  const leaves = []
  const walk = (node) => {
    if (node.children.length === 0) leaves.push(node)
    for (const child of node.children) {
      parentOf.set(child, node)
      walk(child)
    }
  }
  walk(tree)
  const routeOf = (leaf) => {
    const route = []
    for (let node = leaf; node !== undefined; node = parentOf.get(node)) {
      route.push(node)
      if (route.length > 512) break // 防御：坏数据不该让渲染卡死
    }
    return route
  }
  const forest = []
  for (const leaf of leaves) {
    const route = routeOf(leaf)
    let siblings = forest
    for (let index = 0; index < route.length; index += 1) {
      const node = route[index]
      const key = keyOf(node)
      let next = siblings.find((entry) => entry.key === key)
      if (next === undefined) {
        next = {
          key,
          name: node.name,
          path: node.path,
          line: node.line,
          // 调用处属于「上一行 → 这一行」的边：由当前节点（调用者）提供。
          callSite: undefined,
          focus: node.focus === true,
          recursive: node.recursive === true,
          children: [],
        }
        siblings.push(next)
      }
      if (index + 1 < route.length && node.callSite !== undefined && next.callSite === undefined) {
        next.callSite = node.callSite
      }
      siblings = next.children
    }
  }
  const order = (node) => {
    node.children.sort((a, b) => (Number(a.line) || 0) - (Number(b.line) || 0))
    for (const child of node.children) order(child)
  }
  for (const entry of forest) order(entry)
  return forest.sort(ideChainCompareBranches)
}

/** How many methods one tree holds. */
function ideChainCount(node) {
  if (node === undefined || node === null) return 0
  return 1 + node.children.reduce((sum, child) => sum + ideChainCount(child), 0)
}

/**
 * Build the caller tree of one method.
 *
 * @param store - the workspace store; it reads the files that are not open.
 * @param root - `{ name, path, line, position }`, the clicked method.
 * @param options.onPartial - called with the tree after each level, so the
 *   popup can paint what is known instead of waiting for the deepest caller.
 * @param options.levels - how many caller levels to walk (默认一直爬到没有调用方).
 * @returns the tree, filled in.
 */
async function ideCallChain(store, root, options = {}) {
  // Which declarations already sit on the path from the clicked method to this
  // node. Recursion is the only natural stop, and it has to be per path: a
  // method reached through two routes is drawn on both.
  const tree = {
    ...root,
    focus: true,
    children: [],
    chainKeys: new Set([`${root.path}:${root.line}`]),
    childKeys: new Set(),
  }
  const files = new Map()
  const linesOf = (path) => {
    let pending = files.get(path)
    if (pending === undefined) {
      pending = Promise.resolve(store.readLines(path)).then((lines) => (Array.isArray(lines) ? lines : []))
      files.set(path, pending)
    }
    return pending
  }
  const declarationsByFile = new Map()
  const declarationsOf = (path) => {
    let pending = declarationsByFile.get(path)
    if (pending === undefined) {
      const adapter = ideChainLanguageAdapterOf(path)
      pending = linesOf(path).then((lines) => adapter.declarations(lines, 0, lines.length))
      declarationsByFile.set(path, pending)
    }
    return pending
  }
  /**
   * Whether a call site belongs to a different declaration of the same name.
   *
   * `findReferences` may answer with the whole overload group, and the text
   * fallback cannot tell two overloads apart at all — both hand a 4-argument
   * call to the 5-parameter method. Arity is the one thing a call site states
   * about itself, so it decides; when either side cannot be read the call is
   * kept, because a missing caller is worse than a doubtful one.
   */
  const belongsToAnotherOverload = async (node, location) => {
    const callerLines = await linesOf(location.path)
    const open = ideParenIndex(callerLines[location.line - 1], node.name)
    if (open < 0) return false
    const overloads = (await declarationsOf(node.path)).filter((entry) => entry.name === node.name)
    if (overloads.length < 2) return false
    const args = ideArityAt(callerLines, location.line - 1, open)
    const params = ideArityAt(await linesOf(node.path), node.position.line, node.position.character)
    return args >= 0 && params >= 0 && args !== params
  }
  /**
   * The method containing a call site, or nothing when it sits outside one.
   *
   * `findReferences` also answers with the symbol's own declaration (and, for a
   * contract, the declarations of its overrides). Those lines declare a method
   * instead of calling one, so they are not call sites and must not become a
   * caller — reading one as "the previous method calls it" is what made every
   * arrow point at the parent's own signature line.
   */
  const callerAt = async (path, line, name) => {
    const lines = await linesOf(path)
    const adapter = ideChainLanguageAdapterOf(path)
    if (adapter.isDeclarationLine(lines, line, name)) return 'declaration'
    // 调用可能就和 JS 箭头函数的声明写在同一行（const f = () => target()）：
    // 这里要让上层那行也算进「所属方法」，不能再只找严格在它上面的声明。
    const declaration = adapter.enclosing(lines, line + 1)
    if (declaration === undefined) return undefined
    return {
      name: declaration.name,
      line: declaration.index + 1,
      position: { line: declaration.index, character: declaration.column },
    }
  }

  // The engine may be down (or its project model incomplete). A chain that
  // silently answers "no callers" in that state is worse than a text-matched
  // one, so a level with no semantic references falls back to the same
  // receiver-checked text search the usages popup uses.
  let textual = false
  let failure = ''
  const textualCallersOf = async (node) => {
    const lines = await linesOf(node.path)
    const lineText = String(lines[node.position.line] ?? '')
    const afterName = lineText.slice(node.position.character + String(node.name ?? '').length)
    if (!afterName.trimStart().startsWith('(')) return []
    const ownerNames = ideJavaFallbacksApply(node.path)
      ? [ideClassName(node.path), ...ideContractNames(lines)].filter((name) => name !== '')
      : []
    const rows = await ideTextualCallers(store, node.path, node.position, node.name, IDE_CHAIN_CHILDREN, {
      requireReceiver: !/\bstatic\b/.test(lineText),
      ownerNames,
    }).catch(() => [])
    if (rows.length === 0) return []
    textual = true
    return rows.map((row) => ({ path: row.path, line: row.line }))
  }

  let level = [tree]
  let count = 1
  let truncated = false
  let climbed = 0
  while (level.length > 0) {
    if (count >= IDE_CHAIN_NODES) {
      truncated = true
      break
    }
    const next = []
    /** Turn caller locations into child nodes; returns how many were added. */
    const attach = async (node, list) => {
      let added = 0
      for (const location of list) {
        if (count >= IDE_CHAIN_NODES) {
          truncated = true
          break
        }
        if (typeof location?.path !== 'string' || typeof location?.line !== 'number') continue
        // The declaration of the method we are walking is not a call to it.
        if (location.path === node.path && location.line === node.line) continue
        const caller = await callerAt(location.path, location.line, node.name)
        if (caller === 'declaration') continue
        // A call site outside any method (a field initialiser, a static block):
        // the line itself is the node, so the chain never loses that caller.
        const target = caller ?? {
          name: ideBasename(location.path),
          line: location.line,
          position: { line: location.line - 1, character: 0 },
        }
        const key = `${location.path}:${target.line}`
        if (node.childKeys.has(key)) continue
        // A call site names its method by name alone, so it can land under the
        // wrong overload — the same line then shows up in two branches.
        if (await belongsToAnotherOverload(node, location)) continue
        // Checked after the filters, so the flag means a real caller was left
        // out — a seventh declaration on the line is not "more callers".
        if (added >= IDE_CHAIN_CHILDREN) {
          truncated = true
          break
        }
        node.childKeys.add(key)
        count += 1
        added += 1
        if (node.chainKeys.has(key)) {
          // The caller is already on this path: recursion, the one case where a
          // branch stops while callers still exist.
          node.children.push({
            ...target,
            path: location.path,
            callSite: { path: location.path, line: location.line },
            recursive: true,
            children: [],
          })
          continue
        }
        const child = {
          ...target,
          path: location.path,
          callSite: { path: location.path, line: location.line },
          children: [],
          chainKeys: new Set([...node.chainKeys, key]),
          childKeys: new Set(),
        }
        node.children.push(child)
        next.push(child)
      }
      return added
    }
    for (const node of level) {
      const [answer, contract] = await Promise.all([
        ideLspQuery(ideLspPayload(store, 'findReferences', node.path, node.position)).catch((error) => {
          if (failure === '') {
            failure = ideLspFailureText({
              operation: 'findReferences',
              code: typeof error?.code === 'string' ? error.code : 'lsp-failed',
              detail: String(error?.detail ?? '').slice(0, 160),
            })
          }
          return undefined
        }),
        ideContractReferences(store, node.path, await linesOf(node.path), node.name),
      ])
      const semantic = [...(Array.isArray(answer?.locations) ? answer.locations : []), ...contract]
      let locationList = semantic
      // `textualCallersOf` flags the tree itself when it actually finds rows.
      if (semantic.length === 0) locationList = await textualCallersOf(node)
      let added = await attach(node, locationList)
      // `findReferences` answers with declarations too (the interface's own
      // signature, the override being walked). When nothing but declarations
      // came back, the semantic answer cannot show a single caller — text
      // matching is the honest answer, not "this is the entry point".
      if (added === 0 && semantic.length > 0) {
        const textualRows = await textualCallersOf(node)
        if (textualRows.length > 0) {
          textual = true
          added = await attach(node, textualRows)
        }
      }
    }
    level = next
    options.onPartial?.(tree)
    climbed += 1
    if (options.levels !== undefined && climbed >= Number(options.levels)) break
  }
  tree.textual = textual
  tree.failed = textual ? '' : failure
  tree.truncated = truncated
  return tree
}

/** `OrderQueryServiceImpl:339` — the file without its directory or extension. */
function ideChainFileOf(path) {
  const name = ideBasename(path)
  return name.endsWith('.java') ? name.slice(0, -'.java'.length) : name
}

/**
 * Branch order for the popup: by the caller's file name, so every branch that
 * starts in one file sits together. A same-name tie falls back to the whole
 * path and then the line, which keeps the list stable while it is being filled
 * in level by level.
 *
 * Plain code-unit comparison, not `localeCompare`: the order must not depend on
 * the machine's locale (and the same list has to be checked by the tests).
 */
function ideChainCompareBranches(a, b) {
  const compare = (left, right) => (left < right ? -1 : (left > right ? 1 : 0))
  const byFile = compare(ideChainFileOf(a?.path ?? '').toLowerCase(), ideChainFileOf(b?.path ?? '').toLowerCase())
  if (byFile !== 0) return byFile
  const byPath = compare(String(a?.path ?? ''), String(b?.path ?? ''))
  if (byPath !== 0) return byPath
  return (Number(a?.line) || 0) - (Number(b?.line) || 0)
}

/** The rows one branch would draw, as a single comparable string. */
function ideChainSignature(node) {
  const site = node.callSite === undefined ? '' : node.callSite.line
  return `${node.path}:${node.line}@${site}/${node.children.map(ideChainSignature).join(',')}`
}

/** One row per distinct chain: two walks that draw the same rows are noise. */
function ideChainDistinct(forest) {
  const seen = new Set()
  const out = []
  for (const entry of forest) {
    const key = ideChainSignature(entry)
    if (seen.has(key)) continue
    seen.add(key)
    out.push(entry)
  }
  return out
}

/** One node card plus its children, joined by rounded elbows. */
function IdeChainNode({ node, depth, onPick, tr, seen }) {
  const where = `${ideChainFileOf(node.path)}:${node.line}`
  const key = `${node.path}:${node.line}`
  // 同一个方法经两条真实路径出现时标一下，免得被当成渲染重复。
  const repeated = seen !== undefined && seen.has(key)
  if (seen !== undefined) seen.add(key)
  return h('div', { className: 'iw-chain-node' }, [
    h('button', {
      key: 'row',
      type: 'button',
      className: `iw-chain-row${node.focus === true ? ' root' : ''}`,
      title: `${node.path}:${node.line}`,
      onClick: () => onPick(node.path, node.line),
    }, [
      h('span', { key: 'dot', className: 'iw-chain-dot' }),
      h('span', { key: 'n', className: 'iw-chain-name' }, node.name),
      h('span', { key: 'p', className: 'iw-chain-where' }, where),
      node.recursive === true
        ? h('span', { key: 'r', className: 'iw-chain-recursive' }, tr('chainRecursive'))
        : null,
      repeated
        ? h('span', { key: 'rep', className: 'iw-chain-seen', title: tr('chainSeenHint') }, '↩')
        : null,
      node.callSite === undefined
        ? null
        : h('span', { key: 's', className: 'iw-chain-site', title: `${node.callSite.path}:${node.callSite.line}` }, `← :${node.callSite.line}`),
    ]),
    node.children.length === 0
      ? null
      : h('div', { key: 'children', className: 'iw-chain-children' }, node.children.map((child) => h(IdeChainNode, {
        key: `${child.path}:${child.line}`,
        node: child,
        depth: depth + 1,
        onPick,
        tr,
        seen,
      }))),
  ])
}

/** Width of the call-chain popup, matching `.iw-pop-chain` in the stylesheet. */
const IDE_CHAIN_POPUP_WIDTH = 600

/** The popup: one tree, one row per method; clicking a row jumps to it. */
function IdeChainPopup({ popup, tr, onPick, onClose }) {
  // Same clipping trap as the usage popup: `position: fixed` inside the panel is
  // cut by the panel's edges, so the placement helper clamps and flips it.
  const placement = useMenuPlacement(popup.x, popup.y, IDE_CHAIN_POPUP_WIDTH)
  const ref = placement.ref
  // The popup owns the keyboard while it is open: capture-phase, so no other
  // handler has to be focused for Esc to close it.
  useEffect(() => {
    if (ref.current !== null && typeof ref.current.focus === 'function') ref.current.focus()
  }, [])
  useEffect(() => {
    const onDown = (event) => {
      const element = event.target
      if (element instanceof Element && element.closest('.iw-pop') !== null) return
      onClose()
    }
    const onKey = (event) => {
      if (event.key !== 'Escape') return
      event.preventDefault()
      event.stopPropagation()
      onClose()
    }
    globalThis.addEventListener('pointerdown', onDown, true)
    globalThis.addEventListener('keydown', onKey, true)
    return () => {
      globalThis.removeEventListener('pointerdown', onDown, true)
      globalThis.removeEventListener('keydown', onKey, true)
    }
  }, [onClose])

  const root = popup.tree
  const forest = root === undefined ? [] : ideChainDistinct(ideChainInverted(root).sort(ideChainCompareBranches))
  // 数字跟画面一致：合并入口后不再等于调用者树的原始节点数。
  const count = forest.reduce((sum, entry) => sum + ideChainCount(entry), 0)
  const status = popup.state === 'loading'
    ? tr('chainLoading')
    : `${count}${typeof popup.ms === 'number' ? ` · ${popup.ms}ms` : ''}`
  const notes = []
  if (root !== undefined) {
    if (root.textual === true || root.failed) notes.push(tr('chainTextual'))
    if (root.truncated === true) notes.push(tr('chainTruncated'))
  }
  const note = notes.join(' · ')
  // 同一份渲染里已经出现过的节点：跨分支共用，不能每条入口各建一个 Set。
  const seenNodes = new Set()
  const body = h(React.Fragment, null, [
    h('div', { key: 'rule', className: 'iw-chain-rule' }, tr('chainRule')),
    note === '' ? null : h('div', { key: 'note', className: 'iw-chain-note' }, note),
    root === undefined || (count <= 1 && popup.state === 'ready')
      ? h('div', { key: 'empty', className: 'iw-hint' }, popup.empty ?? tr('chainNone'))
      : h('div', { key: 'forest', className: 'iw-chain-roots' }, forest.map((entry, index) => h(IdeChainNode, {
        key: `${entry.path}:${entry.line}:${index}`,
        node: entry,
        depth: 0,
        onPick,
        tr,
        seen: seenNodes,
      }))),
  ])
  return h('div', {
    ref,
    tabIndex: -1,
    className: 'iw-pop iw-pop-chain',
    style: placement.style,
    role: 'dialog',
    'aria-label': popup.name,
  }, [
    h('div', { key: 'head', className: 'iw-pop-head' }, [
      h('span', { key: 'n', className: 'iw-pop-name' }, popup.name),
      h('span', { key: 'c', className: 'iw-pop-count', title: tr('chainHint') }, status),
    ]),
    h('div', { key: 'body', className: 'iw-pop-body' }, body),
  ])
}

/* ---- Call-chain mind map ------------------------------------------------ */

/** Width of the centred mind-map popup, matching `.iw-pop-chainmap` in CSS. */
const IDE_CHAIN_MAP_WIDTH = 960
/**
 * Safety ceilings, not a display policy: a generated or giant method can carry
 * hundreds of call expressions, and going through goToDefinition for every one
 * of them must not lock the popup up forever. Ordinary methods list everything;
 * these limits are only reached by pathological bodies.
 */
const IDE_CHAIN_MAP_CALLEES = 200
const IDE_CHAIN_MAP_CALLS = 400

/**
 * A caller's words that end in `(` but are not method calls.
 *
 * The list covers Java plus the usual JS/TS keywords so the text scan is also
 * harmless for the other languages the editor opens.
 */
const IDE_CHAIN_CALL_WORDS = new Set([
  'if', 'else', 'for', 'while', 'do', 'switch', 'case', 'default', 'try', 'catch', 'finally',
  'synchronized', 'return', 'throw', 'new', 'this', 'super', 'assert', 'yield', 'when',
  'class', 'interface', 'enum', 'record', 'extends', 'implements', 'instanceof', 'package',
  'import', 'void', 'var', 'let', 'const', 'function', 'typeof', 'sizeof', 'delete', 'await',
  'async', 'with', 'in', 'is', 'as',
])

/**
 * Java 属性的 getter / setter，调用链里不画。
 *
 * 只对 Java 源码生效（jar 源码按 Java 算），其它语言里同名的普通方法不受影响。
 * 按约定看方法名：`getXxx` / `setXxx`（get/set 后必须是大写字母）。Lombok
 * 生成的访问器没有源码，按名字认也正好覆盖到。
 */
function ideChainPropertyAccessor(name, path) {
  return ideChainLanguageAdapterOf(path).ignorePropertyAccessor(name)
}

/**
 * Method-body source with comments and string literals blanked out.
 *
 * `foo()` in a comment or a string is not a call. Offsets stay exactly where
 * they were (characters are replaced by spaces, never removed), so a match
 * index is still its UTF-16 column.
 */
function ideChainCodeLines(lines, from, to) {
  const list = Array.isArray(lines) ? lines : []
  const start = Math.max(0, Number(from) || 0)
  const last = Number.isFinite(to) ? Math.min(list.length - 1, Number(to)) : list.length - 1
  const out = []
  let block = false
  let quote = ''
  for (let row = start; row <= last; row += 1) {
    const text = String(list[row] ?? '')
    const chars = text.split('')
    for (let index = 0; index < text.length; index += 1) {
      const char = text[index]
      if (block) {
        chars[index] = ' '
        if (char === '*' && text[index + 1] === '/') {
          chars[index + 1] = ' '
          index += 1
          block = false
        }
        continue
      }
      if (quote !== '') {
        if (quote === '"""') {
          if (text.slice(index, index + 3) === '"""') {
            chars[index] = ' '
            chars[index + 1] = ' '
            chars[index + 2] = ' '
            index += 2
            quote = ''
          } else {
            chars[index] = ' '
          }
          continue
        }
        chars[index] = ' '
        if (char === '\\') {
          if (index + 1 < text.length) chars[index + 1] = ' '
          index += 1
          continue
        }
        if (char === quote) quote = ''
        continue
      }
      if (char === '/' && text[index + 1] === '*') {
        chars[index] = ' '
        chars[index + 1] = ' '
        index += 1
        block = true
        continue
      }
      if (char === '/' && text[index + 1] === '/') {
        for (let rest = index; rest < text.length; rest += 1) chars[rest] = ' '
        break
      }
      if (char === '"' || char === "'" || char === '`') {
        if (char === '"' && text.slice(index, index + 3) === '"""') {
          chars[index] = ' '
          chars[index + 1] = ' '
          chars[index + 2] = ' '
          index += 2
          quote = '"""'
          continue
        }
        chars[index] = ' '
        quote = char
      }
    }
    out.push(chars.join(''))
  }
  return out
}

/**
 * Raw method-call candidates inside a line range (0-based, inclusive).
 *
 * @returns `{ name, position }[]`; duplicates are kept because each call site
 *   still has to be resolved on its own (`service.a()` and `other.a()` may name
 *   different methods).
 */
function ideChainCallCandidates(lines, from, to) {
  const list = Array.isArray(lines) ? lines : []
  const base = Math.max(0, Number(from) || 0)
  const code = ideChainCodeLines(list, from, to)
  const calls = []
  for (let offset = 0; offset < code.length; offset += 1) {
    const text = code[offset]
    for (const match of text.matchAll(/\b([A-Za-z_$][\w$]*)\s*\(/g)) {
      const name = match[1]
      if (IDE_CHAIN_CALL_WORDS.has(name)) continue
      const before = text.slice(0, match.index)
      if (/@\s*$/.test(before)) continue
      if (/\bnew\s+(?:[\w$]+\.)*$/.test(before)) continue
      calls.push({ name, position: { line: base + offset, character: match.index } })
    }
  }
  return calls
}

/** 通用适配：按旧有的 Java 形状从候选里去掉方法声明。 */
function ideChainCallSites(lines, from, to) {
  const list = Array.isArray(lines) ? lines : []
  return ideChainCallCandidates(lines, from, to)
    .filter((call) => !ideTextualIsDeclaration(String(list[call.position.line] ?? ''), call.name))
}

/** JavaScript / TypeScript 适配：用 JS 声明扫描，不用 Java 形状。 */
function ideChainJsCallSites(lines, from, to) {
  const declarations = ideJsDeclarations(lines, from, to + 1)
  const declared = new Set(declarations.map((entry) => `${entry.index}:${entry.name}`))
  return ideChainCallCandidates(lines, from, to)
    .filter((call) => !declared.has(`${call.position.line}:${call.name}`))
}

/**
 * The brace-delimited body of the method starting at `lineIndex`.
 *
 * Fallback for a language without a symbols parser: the host outline is the
 * precise source, but reading the braces from the blanked source still works
 * for every language whose methods have a body.
 * 括号里的 `{}`（例如 JS 的 `options = {}`）不算方法体；只认括号外的那个 `{`。
 */
function ideChainBodyRange(lines, lineIndex) {
  const list = Array.isArray(lines) ? lines : []
  const start = Math.max(0, Number(lineIndex) || 0)
  const code = ideChainCodeLines(list, start, list.length - 1)
  let openAt = -1
  let openRow = -1
  let paren = 0
  let bracket = 0
  for (let row = 0; row < code.length && row < 32; row += 1) {
    const text = code[row] ?? ''
    for (let at = 0; at < text.length; at += 1) {
      const char = text[at]
      if (char === '(') paren += 1
      else if (char === ')') paren = Math.max(0, paren - 1)
      else if (char === '[') bracket += 1
      else if (char === ']') bracket = Math.max(0, bracket - 1)
      else if (char === '{' && paren === 0 && bracket === 0) {
        openAt = at
        openRow = row
        break
      } else if (char === ';' && paren === 0 && bracket === 0) {
        return undefined
      }
    }
    if (openRow >= 0) break
  }
  if (openRow < 0) return undefined
  let depth = 0
  for (let row = openRow; row < list.length; row += 1) {
    const text = code[row] ?? ''
    for (let at = row === openRow ? openAt : 0; at < text.length; at += 1) {
      if (text[at] === '{') depth += 1
      else if (text[at] === '}') {
        depth -= 1
        if (depth === 0) return { from: start + openRow, to: start + row }
      }
    }
  }
  return undefined
}

/**
 * What the selected method calls, resolved through goToDefinition.
 *
 * A regex alone cannot tell an overload apart, nor know whether `service.sync()`
 * is on the interface or on some dependency. The body scan only supplies
 * candidates; the language service decides what each one is. Calls with no
 * definition are counted as missed instead of guessed.
 *
 * @returns `{ callees, missed, truncated }`
 */
async function ideChainCalleesOf(store, root) {
  const result = { callees: [], missed: 0, truncated: false }
  const state = store.getState()
  const workspaceRoot = state.rootPath
  if (workspaceRoot === '' || typeof root?.path !== 'string' || root.path === '') return result
  const lines = await store.readLines(root.path).catch(() => [])
  if (!Array.isArray(lines) || lines.length === 0) return result
  const positionLine = typeof root.position?.line === 'number' ? root.position.line : (Number(root.line) || 1) - 1

  let range
  const outline = await ideSymbolsOf(workspaceRoot, root.path).catch(() => ({ ok: false }))
  if (outline?.ok === true) {
    const symbol = ideEnclosingSymbolOf(outline.symbols, positionLine)
    if (symbol !== undefined
      && (symbol.kind === 'method' || symbol.kind === 'constructor' || symbol.kind === 'function')
      && typeof symbol.startLine === 'number' && typeof symbol.endLine === 'number') {
      range = { from: symbol.startLine, to: symbol.endLine }
    }
  }
  if (range === undefined) range = ideChainBodyRange(lines, positionLine)
  if (range === undefined) return result

  const calls = ideChainLanguageAdapterOf(root.path).callSites(lines, range.from, range.to)
    .filter((call) => !ideChainPropertyAccessor(call.name, root.path))
  const rootKey = `${root.path}:${Number(root.line) || positionLine + 1}`
  const seen = new Set()
  let failures = 0
  for (let index = 0; index < calls.length; index += 1) {
    if (index >= IDE_CHAIN_MAP_CALLS) {
      result.truncated = true
      break
    }
    const call = calls[index]
    if (result.callees.length >= IDE_CHAIN_MAP_CALLEES) {
      result.truncated = true
      break
    }
    let answer
    try {
      answer = await ideLspQuery(ideLspPayload(store, 'goToDefinition', root.path, call.position))
    } catch (error) {
      failures += 1
      continue
    }
    const locations = Array.isArray(answer?.locations) ? answer.locations : []
    const target = locations.find((entry) => typeof entry?.path === 'string' && entry.path !== '' && typeof entry?.line === 'number')
    if (target === undefined) {
      result.missed += 1
      continue
    }
    const key = `${target.path}:${target.line}`
    if (key === rootKey || seen.has(key)) continue
    seen.add(key)
    result.callees.push({
      name: call.name,
      path: target.path,
      line: target.line,
      callSite: { path: root.path, line: call.position.line + 1, character: call.position.character },
    })
  }
  // Query failures shouldn't be disguised as calls the service answered with nothing.
  if (failures > 0) result.missed += failures
  return result
}

/**
 * 只查一个节点自己的下一层：调用方节点查它的调用方，被调用方节点查它的被调用方。
 *
 * 每次展开只查询点开的这一个方法，不能把整层的所有节点一次性查完。
 * 返回的是未挂载的叶子；界面的树形结构会把它挂到对应节点下面。
 */
async function ideChainChildrenOf(store, node, side) {
  if (side === 'callers') {
    const tree = await ideCallChain(store, {
      name: node.name,
      path: node.path,
      line: node.line,
      position: node.position ?? { line: Math.max(0, (Number(node.line) || 1) - 1), character: 0 },
    }, { levels: 1 })
    return (Array.isArray(tree.children) ? tree.children : [])
      .filter((child) => !ideChainPropertyAccessor(child.name, child.path))
      .map((child) => ({
        name: child.name,
        path: child.path,
        line: child.line,
        recursive: child.recursive === true,
        position: child.position,
        callSite: child.callSite,
      }))
  }
  const found = await ideChainCalleesOf(store, node)
  return (Array.isArray(found.callees) ? found.callees : []).map((child) => ({
    name: child.name,
    path: child.path,
    line: child.line,
    callSite: child.callSite,
  }))
}

/** 按下标路径取树上的节点（`[1, 0]` 表示第二个子节点的第一个子节点）。 */
function ideChainNodeAt(nodes, path) {
  if (!Array.isArray(path) || path.length === 0) return undefined
  let list = Array.isArray(nodes) ? nodes : []
  let node
  for (const index of path) {
    node = Array.isArray(list) ? list[index] : undefined
    if (node === undefined) return undefined
    list = Array.isArray(node.children) ? node.children : []
  }
  return node
}

/**
 * 不可变地更新树上的一个节点：只浅拷贝路径上的数组和节点。
 * 路径无效时原样返回，调用方不需要先做一遍检查。
 */
function ideChainUpdateNode(nodes, path, change) {
  if (!Array.isArray(path) || path.length === 0 || !Array.isArray(nodes)) return nodes
  const index = path[0]
  const node = nodes[index]
  if (node === undefined) return nodes
  if (path.length === 1) {
    const next = typeof change === 'function' ? change(node) : change
    if (next === node) return nodes
    const copy = nodes.slice()
    copy[index] = next
    return copy
  }
  const children = ideChainUpdateNode(node.children, path.slice(1), change)
  if (children === node.children) return nodes
  const copy = nodes.slice()
  copy[index] = { ...node, children }
  return copy
}

/** 已加载的调用链树一共有多少个节点（折叠着也算）。 */
function ideChainCountTree(nodes) {
  let count = 0
  for (const node of Array.isArray(nodes) ? nodes : []) {
    count += 1
    if (Array.isArray(node.children)) count += ideChainCountTree(node.children)
  }
  return count
}

/** 已经展开过的节点数（含没有子节点、只显示「无」的）。 */
function ideChainLoadedCount(nodes) {
  let count = 0
  for (const node of Array.isArray(nodes) ? nodes : []) {
    if (node.loaded === true) count += 1
    if (Array.isArray(node.children)) count += ideChainLoadedCount(node.children)
  }
  return count
}

/**
 * 调用链的连线：一条横向的三次贝塞尔。
 *
 * 两个端点在同一水平线上时也给控制点一点上下错位，避免画成一条生硬的直线。
 */
function ideChainCurvePath(x1, y1, x2, y2) {
  const dx = x2 - x1
  const bend = Math.max(16, Math.abs(dx) * 0.5)
  const direction = dx >= 0 ? 1 : -1
  const lift = Math.abs(y2 - y1) < 1.5 ? Math.min(10, Math.abs(dx) * 0.16) : 0
  const round = (value) => Math.round(value * 10) / 10
  return `M ${round(x1)} ${round(y1)} C ${round(x1 + direction * bend)} ${round(y1 - lift)}, ${round(x2 - direction * bend)} ${round(y2 + lift)}, ${round(x2)} ${round(y2)}`
}

/** 新建一个尚未展开的树节点：点开它时再填充 children。 */
function ideChainLeafNode(node) {
  return {
    name: node.name,
    path: node.path,
    line: node.line,
    recursive: node.recursive === true,
    position: node.position,
    callSite: node.callSite,
    children: [],
    loaded: false,
    loading: false,
  }
}

/**
 * 卡片上的行号和点击跳转要用的位置：是这条「调用关系」所在的那一行。
 *
 * 调用方节点记录的是它调用当前方法的那一行；被调用方节点记录的是当前方法
 * 里调用它的那一行。两边都挂在 `callSite` 上，声明位置仍留在 `line`。
 */
function ideChainCallTarget(node) {
  const site = node?.callSite
  return {
    path: typeof site?.path === 'string' && site.path !== '' ? site.path : node?.path,
    line: typeof site?.line === 'number' ? site.line : node?.line,
  }
}

/**
 * The declaration the call-chain map is centred on.
 *
 * Alt+click often lands on a **call site** (maybe inside another method). Using
 * the clicked line as the centre makes the left and right halves disagree:
 * findReferences at the call answers for the called method, while a body scan
 * from that line finds the enclosing method's own calls. Both sides must be
 * anchored on the declaration this gesture finally resolves to.
 *
 * When no definition was found, the clicked location stays as the centre but
 * `canScanBody` is false: scanning its enclosing method would be a guess.
 *
 * @returns `{ root, canScanBody, unresolved }`
 */
function ideChainCenterOf(clicked, name, located, declaresHere) {
  const hit = Array.isArray(located)
    ? located.find((entry) => typeof entry?.path === 'string' && entry.path !== '' && typeof entry?.line === 'number')
    : undefined
  if (hit === undefined) {
    return { root: clicked, canScanBody: declaresHere === true, unresolved: declaresHere !== true }
  }
  return {
    root: {
      name,
      path: hit.path,
      line: hit.line,
      position: { line: hit.line - 1, character: Number.isFinite(hit.character) ? hit.character : 0 },
    },
    canScanBody: true,
    unresolved: false,
  }
}

/** One clickable method card on either side of the mind map. */
function IdeChainMapCard({ node, tr, onPick }) {
  const className = ideClassName(node.path)
  const label = className === '' ? node.name : `${className}.${node.name}`
  // 卡片上的行号是这条调用关系发生的位置：调用方指「它调用当前方法的那行」，
  // 被调用方指「当前方法里调用它的那行」。点击卡片也跳到这个位置。
  const { path: targetPath, line: targetLine } = ideChainCallTarget(node)
  const lineLabel = Number.isFinite(targetLine) ? String(targetLine) : ''
  return h('button', {
    type: 'button',
    className: 'iw-cmap-node',
    title: `${targetPath}:${targetLine}\n${tr('chainHint')}${node.recursive === true ? ` · ${tr('chainRecursive')}` : ''}`,
    onClick: () => onPick(targetPath, targetLine),
  }, [
    h('span', { key: 'n', className: 'iw-cmap-text' }, label),
    lineLabel === '' ? null : h('span', { key: 'line', className: 'iw-cmap-line' }, lineLabel),
    node.recursive === true ? h('span', { key: 'r', className: 'iw-cmap-recursive' }, '\u21bb') : null,
  ])
}

/**
 * 树上的一个方法节点：卡片 + 它自己的展开按钮（`<` 查调用方，`>` 查被调用方）。
 *
 * 只有点开的那个节点才会发起查询；它加载出的子节点排在更外侧的一列，每个
 * 子节点又有自己的按钮。加载完成后这个节点的按钮就消失（不变成折叠箭头）。
 */
function IdeChainMapNode({ node, side, path, tr, onPick, onExpand }) {
  const children = Array.isArray(node.children) ? node.children : []
  const loaded = node.loaded === true
  const busy = node.loading === true
  const label = busy ? tr('chainMapLoading') : side === 'left' ? tr('chainMapLoadCallers') : tr('chainMapLoadCallees')
  const arrow = node.recursive === true || loaded ? null : h('button', {
    key: 'expand',
    type: 'button',
    className: `iw-cmap-arrow ${side}`,
    disabled: busy,
    title: label,
    'aria-label': label,
    onClick: () => {
      if (typeof onExpand === 'function') onExpand(side === 'left' ? 'callers' : 'callees', path)
    },
  }, busy ? '\u2026' : side === 'left' ? '<' : '>')
  const card = h(IdeChainMapCard, { key: 'card', node, tr, onPick })
  const parts = [
    h('div', { key: 'row', className: `iw-cmap-row ${side}` }, side === 'left' ? [arrow, card] : [card, arrow]),
  ]
  if (loaded && children.length === 0) {
    parts.push(h('div', { key: 'none', className: `iw-cmap-child-none ${side}` }, tr('chainMapNone')))
  }
  if (loaded && children.length > 0) {
    parts.push(h('div', { key: 'children', className: `iw-cmap-children ${side}` }, children.map((child, index) => h(IdeChainMapNode, {
      key: `${child.path}:${child.line}:${index}`,
      node: child,
      side,
      path: [...path, index],
      tr,
      onPick,
      onExpand,
    }))))
  }
  return h('div', { className: `iw-cmap-branch ${side}` }, parts)
}

/**
 * The call-chain mind map: callers left, the selected method in the middle,
 * the methods it calls on the right.
 */
function IdeChainMapPopup({ popup, tr, onPick, onClose, onExpand }) {
  const placement = useMenuPlacement(popup.x, popup.y, IDE_CHAIN_MAP_WIDTH)
  const ref = placement.ref
  const rootRef = useRef(null)
  const callers = Array.isArray(popup.callers) ? popup.callers : []
  const callees = Array.isArray(popup.callees) ? popup.callees : []
  const callerCount = ideChainCountTree(callers)
  const calleeCount = ideChainCountTree(callees)
  const loadedCallerCount = ideChainLoadedCount(callers)
  const loadedCalleeCount = ideChainLoadedCount(callees)
  const [chainEdges, setChainEdges] = useState('')
  // 连接线用 SVG 贝塞尔曲线画：按每个节点的实际位置量出父 → 子的端点。
  // 直线无法随分支的数量和高度变化，这里由布局测量结果决定曲线形状。
  useLayoutEffect(() => {
    const host = ref.current
    if (host === null || host === undefined || popup.state === 'loading') {
      setChainEdges('')
      return undefined
    }
    const stage = host.querySelector('.iw-cmap-stage')
    if (stage === null) {
      setChainEdges('')
      return undefined
    }
    const draw = () => {
      const stageRect = stage.getBoundingClientRect()
      const paths = []
      const connect = (from, to, side) => {
        const a = from.getBoundingClientRect()
        const b = to.getBoundingClientRect()
        if (a.width === 0 || b.width === 0) return
        const x1 = (side === 'left' ? a.left : a.right) - stageRect.left
        const x2 = (side === 'left' ? b.right : b.left) - stageRect.left
        const y1 = a.top + a.height / 2 - stageRect.top
        const y2 = b.top + b.height / 2 - stageRect.top
        paths.push(ideChainCurvePath(x1, y1, x2, y2))
      }
      const root = stage.querySelector(':scope > .iw-cmap-root')
      if (root !== null) {
        for (const side of ['left', 'right']) {
          const container = stage.querySelector(`:scope > .iw-cmap-side.${side}`)
          if (container === null) continue
          for (const branch of Array.from(container.children)) {
            if (!branch.classList.contains('iw-cmap-branch')) continue
            const node = branch.querySelector(':scope > .iw-cmap-row .iw-cmap-node')
            if (node !== null) connect(root, node, side)
          }
        }
      }
      for (const branch of Array.from(stage.querySelectorAll('.iw-cmap-branch'))) {
        const node = branch.querySelector(':scope > .iw-cmap-row .iw-cmap-node')
        if (node === null) continue
        const side = branch.classList.contains('left') ? 'left' : 'right'
        const children = branch.querySelector(':scope > .iw-cmap-children')
        if (children !== null) {
          for (const child of Array.from(children.children)) {
            if (!child.classList.contains('iw-cmap-branch')) continue
            const childNode = child.querySelector(':scope > .iw-cmap-row .iw-cmap-node')
            if (childNode !== null) connect(node, childNode, side)
          }
        }
        const none = branch.querySelector(':scope > .iw-cmap-child-none')
        if (none !== null) connect(node, none, side)
      }
      const next = paths.join(' ')
      setChainEdges((previous) => (previous === next ? previous : next))
    }
    draw()
    if (typeof ResizeObserver === 'function') {
      const observer = new ResizeObserver(draw)
      observer.observe(stage)
      return () => observer.disconnect()
    }
    return undefined
  }, [popup.seq, popup.state, callers, callees])
  useEffect(() => {
    if (ref.current !== null && typeof ref.current.focus === 'function') ref.current.focus()
  }, [])
  // 名单很长时（大方法可能有几十个被调用方法），body 会滚动；初始滚动位置
  // 若不处理，居中的选中方法会被推到可视区之外。就绪后把中心滚回视口中央。
  useEffect(() => {
    if (popup.state === 'loading') return undefined
    const body = ref.current?.querySelector('.iw-pop-body')
    const center = rootRef.current
    if (body === null || body === undefined || center === null || center === undefined) return undefined
    if (body.scrollHeight <= body.clientHeight + 1) return undefined
    const bodyRect = body.getBoundingClientRect()
    const centerRect = center.getBoundingClientRect()
    body.scrollTop += Math.round(centerRect.top - bodyRect.top - (body.clientHeight - centerRect.height) / 2)
    return undefined
  }, [popup.state, popup.seq])
  // 每点开一层，只把视口移到这次展开那一侧的尽头：调用方滚到最左，被调用方
  // 滚到最右。内容不够宽时浏览器会夹取，不会滚到不存在的空白。
  const chainCountRef = useRef(null)
  useEffect(() => {
    if (popup.state === 'loading') {
      chainCountRef.current = null
      return undefined
    }
    const body = ref.current?.querySelector('.iw-pop-body')
    if (body === null || body === undefined) return undefined
    const counts = { seq: popup.seq, callers: loadedCallerCount, callees: loadedCalleeCount }
    const previous = chainCountRef.current
    chainCountRef.current = counts
    if (previous === null || previous.seq !== counts.seq) return undefined
    if (counts.callers > previous.callers) body.scrollLeft = 0
    else if (counts.callees > previous.callees) body.scrollLeft = body.scrollWidth
    return undefined
  }, [popup.state, popup.seq, loadedCallerCount, loadedCalleeCount])
  useEffect(() => {
    const onDown = (event) => {
      const element = event.target
      if (element instanceof Element && element.closest('.iw-pop') !== null) return
      onClose()
    }
    const onKey = (event) => {
      if (event.key !== 'Escape') return
      event.preventDefault()
      event.stopPropagation()
      onClose()
    }
    globalThis.addEventListener('pointerdown', onDown, true)
    globalThis.addEventListener('keydown', onKey, true)
    return () => {
      globalThis.removeEventListener('pointerdown', onDown, true)
      globalThis.removeEventListener('keydown', onKey, true)
    }
  }, [onClose])

  const loading = popup.state === 'loading'
  const notes = []
  if (!loading) {
    if (popup.rootUnresolved === true) notes.push(tr('chainMapUnresolved'))
    if (popup.callersTextual === true) notes.push(tr('chainTextual'))
    if (popup.callersTruncated === true) notes.push(tr('chainTruncated'))
    if (popup.calleesTruncated === true) notes.push(tr('chainMapTruncated'))
    if (Number(popup.calleesMissed) > 0) notes.push(tr('chainMapMissed', { count: Number(popup.calleesMissed) }))
  }

  const side = (which, nodes) => {
    if (nodes.length === 0) {
      return h('div', {
        key: `${which}-empty`,
        className: `iw-cmap-empty ${which}`,
      }, tr(which === 'left' ? 'chainMapEmptyCallers' : 'chainMapEmptyCallees'))
    }
    return h('div', { key: `${which}-side`, className: `iw-cmap-side ${which}` }, nodes.map((node, index) => h(IdeChainMapNode, {
      key: `${node.path}:${node.line}:${index}`,
      node,
      side: which,
      path: [index],
      tr,
      onPick,
      onExpand,
    })))
  }

  const map = h('div', { key: 'map', className: 'iw-cmap' }, [
    h('div', { key: 'grid', className: 'iw-cmap-grid' }, [
      h('div', { key: 'top', className: 'iw-cmap-top' }, [
        h('div', { key: 'cap-left', className: 'iw-cmap-cap left' }, [
          tr('chainMapCallers'),
          h('span', { key: 'n', className: 'iw-cmap-count' }, String(callerCount)),
        ]),
        h('div', { key: 'cap-center', className: 'iw-cmap-cap center' }, tr('chainMapCurrent')),
        h('div', { key: 'cap-right', className: 'iw-cmap-cap right' }, [
          tr('chainMapCallees'),
          h('span', { key: 'n', className: 'iw-cmap-count' }, String(calleeCount)),
        ]),
      ]),
      h('div', { key: 'stage', className: 'iw-cmap-stage' }, [
        side('left', callers),
        h('div', {
          key: 'root',
          ref: rootRef,
          className: 'iw-cmap-root',
        }, h('div', {
          className: 'iw-cmap-node iw-cmap-current',
          title: `${popup.root?.path ?? ''}:${popup.root?.line ?? ''}`,
        }, h('span', { key: 'n', className: 'iw-cmap-text' }, popup.name))),
        side('right', callees),
        h('svg', {
          key: 'edges',
          className: 'iw-cmap-edges',
          'aria-hidden': 'true',
          focusable: 'false',
        }, h('path', {
          d: chainEdges,
          fill: 'none',
          stroke: 'currentColor',
          strokeWidth: 1.5,
          strokeLinecap: 'round',
        })),
      ]),
    ]),
    notes.length === 0
      ? null
      : h('div', { key: 'notes', className: 'iw-cmap-notes' }, notes.join(' · ')),
  ])

  const status = loading
    ? tr('chainMapLoading')
    : `${tr('chainMapSummary', { callers: callerCount, callees: calleeCount })}${typeof popup.ms === 'number' ? ` · ${popup.ms}ms` : ''}`

  return h('div', {
    ref,
    tabIndex: -1,
    className: 'iw-pop iw-pop-chainmap',
    style: placement.style,
    role: 'dialog',
    'aria-label': popup.name,
  }, [
    h('div', { key: 'head', className: 'iw-pop-head' }, [
      h('span', { key: 'n', className: 'iw-pop-name' }, popup.name),
      h('span', { key: 'c', className: 'iw-pop-count', title: tr('chainHint') }, status),
    ]),
    h('div', { key: 'body', className: 'iw-pop-body' }, loading
      ? h('div', { key: 'loading', className: 'iw-hint iw-cmap-loading' }, tr('chainMapLoading'))
      : map),
  ])
}
