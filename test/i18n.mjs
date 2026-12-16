/**
 * 国际化检查：文案只有一个来源（`locale/*.json`），语言跟随 DSH 的设置。
 *
 * 这一层能挡住三种回归：
 *  - 加了一个 `tr('x')` 却忘了往字典里补 `x`（界面上会原样显示键名）；
 *  - 中英文条目对不齐，或者占位符 `{count}` 只补了一边（会显示成 `{count}`）；
 *  - 英文词典里混进中文 / 全角标点（英文界面里冒出一段中文）。
 *
 * 语言切换本身由 DSH 的 locale 服务驱动，浏览器里实测；这里锁的是数据与选择逻辑。
 */
import { readFileSync, readdirSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const here = dirname(fileURLToPath(import.meta.url))
let failures = 0
const check = (condition, label, detail) => {
  console.log(`${condition ? '  ✓' : '  ✗'} ${label}${detail === undefined ? '' : ` — ${detail}`}`)
  if (!condition) failures += 1
}

const readJson = (name) => JSON.parse(readFileSync(join(here, '..', 'locale', name), 'utf8'))
const zh = readJson('zh.json')
const en = readJson('en.json')
const sourceDir = join(here, '..', 'src', 'client')
const sourceOf = (name) => readFileSync(join(sourceDir, name), 'utf8')
const bundle = readFileSync(join(here, '..', 'client.js'), 'utf8')

/** `{name}` placeholders of one template. */
const placeholders = (text) => [...String(text).matchAll(/\{(\w+)\}/gu)].map((match) => match[1]).sort().join(',')

console.log('\ni18n: 两个字典键集合一致，占位符也一致')
{
  const zhKeys = Object.keys(zh).filter((key) => key !== 'meta')
  const enKeys = Object.keys(en).filter((key) => key !== 'meta')
  const missingEn = zhKeys.filter((key) => !(key in en))
  const missingZh = enKeys.filter((key) => !(key in zh))
  check(missingEn.length === 0, 'every Chinese key exists in English', missingEn.slice(0, 6).join(','))
  check(missingZh.length === 0, 'every English key exists in Chinese', missingZh.slice(0, 6).join(','))

  const shape = []
  for (const key of zhKeys) {
    if (!(key in en)) continue
    if (typeof zh[key] !== 'string' || typeof en[key] !== 'string') shape.push(`${key}:not-a-string`)
    else if (placeholders(zh[key]) !== placeholders(en[key])) shape.push(`${key}:${placeholders(zh[key])}!==${placeholders(en[key])}`)
  }
  check(shape.length === 0, 'both dictionaries fill the same placeholders', shape.slice(0, 6).join(','))

  // 这几个键按语言可以合法为空（英文句子不需要「已」这种前缀）。
  const mayBeEmpty = new Set(['floatStepSharedPrefix'])
  const empty = zhKeys.filter((key) => !mayBeEmpty.has(key) && (zh[key].trim() === '' || en[key].trim() === ''))
  check(empty.length === 0, 'no entry is empty', empty.slice(0, 6).join(','))
}

console.log('\ni18n: 英文词典里没有中文（也不该有全角标点）')
{
  const cjk = Object.entries(en).filter(([key, value]) => key !== 'meta' && typeof value === 'string' && /[\u3000-\u303f\u4e00-\u9fa5\uff00-\uffef]/u.test(value))
  check(cjk.length === 0, 'the English dictionary carries no CJK text', cjk.slice(0, 4).map(([key]) => key).join(','))
  const meta = en.meta ?? {}
  check(typeof meta.title === 'string' && !/[\u4e00-\u9fa5]/u.test(meta.title), 'the plugin title is English too', meta.title)
}

console.log('\ni18n: 代码里用到的每个字面量键都在两个字典里')
{
  const used = new Set()
  for (const name of readdirSync(sourceDir)) {
    if (!name.endsWith('.js')) continue
    const text = sourceOf(name)
    // 只认「纯字面量」调用；`tr('theme_' + id)` 这类拼接的键在运行期才完整。
    for (const match of text.matchAll(/\b(?:tr|translate|storeTranslate|t)\(\s*'([A-Za-z][A-Za-z0-9_.]*)'/gu)) used.add(match[1])
  }
  const missing = [...used].filter((key) => !(key in zh) || !(key in en)).sort()
  check(used.size > 200, 'the scan finds the plugin vocabulary', String(used.size))
  check(missing.length === 0, 'no code key is missing from a dictionary', missing.slice(0, 8).join(','))
}

console.log('\ni18n: 带占位符的模板，调用点把参数都传了')
{
  // 只查「键 + 字面量对象」这种调用；对象里出现该标识符就算传了（含 { source } 简写），
  // 带展开符的调用跳过（参数在运行期才拼出来）。
  const wanted = new Map()
  for (const [key, text] of Object.entries(zh)) {
    if (key === 'meta' || typeof text !== 'string') continue
    const names = [...text.matchAll(/\{(\w+)\}/gu)].map((match) => match[1])
    if (names.length > 0) wanted.set(key, names)
  }
  const misses = []
  for (const name of readdirSync(sourceDir)) {
    if (!name.endsWith('.js')) continue
    const text = sourceOf(name)
    for (const [key, names] of wanted) {
      const literal = key.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
      const call = new RegExp("\\b(?:tr|translate|storeTranslate|t)\\(\\s*'" + literal + "'\\s*,\\s*\\{", 'gu')
      for (const match of text.matchAll(call)) {
        let index = match.index + match[0].length - 1
        let depth = 0
        let end = index
        for (; end < text.length; end += 1) {
          const ch = text[end]
          if (ch === '{') depth += 1
          else if (ch === '}') {
            depth -= 1
            if (depth === 0) break
          }
        }
        const body = text.slice(index, end + 1)
        if (body.includes('...')) continue
        const missing = names.filter((param) => !new RegExp('(^|[^\\w$])' + param + '([^\\w$]|$)', 'u').test(body))
        if (missing.length > 0) {
          const line = text.slice(0, index).split('\n').length
          misses.push(name + ':' + line + ':' + key + ' → ' + missing.join(','))
        }
      }
    }
  }
  check(misses.length === 0, 'every {placeholder} is passed at its call site', misses.slice(0, 8).join(' '))
}

console.log('\ni18n: 安装引导按语言取原文')
{
  for (const [name, english] of [['navigation', 'navigation.en.md'], ['lsp-install', 'lsp-install.en.md'], ['lsp-remove', 'lsp-remove.en.md'], ['lsp-php-install', 'lsp-php-install.en.md']]) {
    const zhText = readFileSync(join(here, '..', 'docs', 'guides', `${name}.md`), 'utf8')
    const enText = readFileSync(join(here, '..', 'docs', 'guides', english), 'utf8')
    check(enText.length > 1000, `${english} is substantial`, `${enText.length} bytes`)
    if (name === 'navigation') {
      check(enText.length < 7000, 'navigation.en.md stays compact', `${enText.length} chars`)
      check(!/^##\s+\d+\.\s*Verify/mu.test(enText)
        && enText.includes('the user does not need to verify anything'),
      'navigation.en.md stops after restart and explicitly skips verification')
    }
    if (name === 'lsp-install' || name === 'lsp-php-install') {
      check(enText.length < 5500, `${english} stays compact`, `${enText.length} chars`)
      check(!/^##\s+\d+\.\s*(?:Verify|Self-test)/mu.test(enText)
        && !enText.includes('Content-Length')
        && enText.includes('the user does not need to verify anything'),
      `${english} skips protocol self-tests and user verification`)
    }
    check(!/[\u4e00-\u9fa5]/u.test(enText), `${english} has no Chinese text`)
    const zhSlots = [...zhText.matchAll(/\{\{(\w+)\}\}/gu)].map((match) => match[1]).sort().join(',')
    const enSlots = [...enText.matchAll(/\{\{(\w+)\}\}/gu)].map((match) => match[1]).sort().join(',')
    check(zhSlots === enSlots, `${english} keeps the placeholder set`, `${zhSlots} vs ${enSlots}`)
  }
  // 构建把两份都内联进来，页面语言切换后不需要重新取文件。
  check(bundle.includes('# Code-navigation install guide (for an AI assistant)'), 'the bundle carries the English navigation guide')
  check(bundle.includes('# For an AI assistant: install the'), 'the bundle carries the English LSP install guide')
  check(bundle.includes('# For an AI assistant: remove the'), 'the bundle carries the English LSP remove guide')
  check(bundle.includes('# For an AI assistant: install the PHP language service'), 'the bundle carries the English PHP install guide')
  check(bundle.includes('# 代码导航安装引导（给 AI 用）'), 'the bundle still carries the Chinese navigation guide')

  // 选择逻辑：语言 id 决定取哪一份；缺英文时退回中文原文。
  const pick = new Function(`
    const IDE_GUIDES = {
      both: { zh: '中文原文', en: 'English original' },
      onlyZh: '只有中文',
    }
    let ideLang = 'en'
    const ideActiveLang = () => ideLang
    ${(() => {
      const source = sourceOf('68-grep.js')
      const start = source.indexOf('function ideGuideText(')
      let depth = 0
      for (let index = source.indexOf('{', start); index < source.length; index += 1) {
        if (source[index] === '{') depth += 1
        else if (source[index] === '}') {
          depth -= 1
          if (depth === 0) return source.slice(start, index + 1)
        }
      }
      throw new Error('ideGuideText not found')
    })()}
    return {
      set: (value) => { ideLang = value },
      text: (id) => ideGuideText(id),
    }
  `)()
  check(pick.text('both') === 'English original', 'the English locale reads the English guide')
  pick.set('zh')
  check(pick.text('both') === '中文原文', 'the Chinese locale reads the Chinese guide')
  check(pick.text('onlyZh') === '只有中文', 'a guide without an English copy still reads')
  check(pick.text('missing') === '', 'an unknown guide is empty, not a crash')
}

console.log(failures === 0 ? '\nall i18n checks passed' : `\n${failures} i18n check(s) failed`)
process.exit(failures === 0 ? 0 : 1)
