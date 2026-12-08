#!/usr/bin/env node
/**
 * 生成自建插件索引 `market/index.json`（DSH 插件索引 format 1）。
 *
 * 数据全部来自 npm registry：凡是声明了 `dsh.bundle` 的版本都会列进去，
 * 所以发版之后重跑一次这个脚本就够了，不需要手工改版本号。
 *
 * 用法：node tools/gen-market-index.mjs [--check]
 *   --check  只校验现有 market/index.json 是否还能从 registry 重新生成（不改文件）
 *
 * 索引托管方式：推上 main 之后用 jsDelivr 直链
 *   https://cdn.jsdelivr.net/gh/simons-jiang/dsh-ide-window@main/market/index.json
 * （实测 200、不重定向，DSH 才收；GitHub raw 也可以，但国内访问慢）
 */
import { readFileSync, writeFileSync, existsSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = dirname(dirname(fileURLToPath(import.meta.url)))
const PACKAGE = 'dsh-ide-window'
const OUTPUT = join(root, 'market/index.json')
const ICON = join(root, 'assets/icon-180.png')

/** 索引显示名与简介：索引源下拉里看到的就是这两行 */
const SCREENSHOTS = join(root, 'screenshots.json')
/** 市场详情页最多展示 6 张，顺序由仓库根的 screenshots.json 决定。 */
const SCREENSHOT_LIMIT = 6
/** 截图直链：和索引一样走 jsDelivr，国内也能开。 */
const SCREENSHOT_BASE = 'https://cdn.jsdelivr.net/gh/simons-jiang/dsh-ide-window@main/'

const INDEX_TITLE = { en: 'simons-jiang plugins', zh: 'simons-jiang 插件' }
const INDEX_DESCRIPTION = {
  en: 'Self-hosted index for the DeepSeek Harness plugins published by simons-jiang.',
  zh: 'simons-jiang 发布的 DeepSeek Harness 插件自建索引。',
}

/**
 * 从 registry 元数据里挑出可以安装的版本。
 */
const versionsOf = (document) => {
  const versions = Object.keys(document.versions ?? {})
  const rows = versions
    .filter((version) => document.versions[version]?.dsh?.bundle)
    .map((version) => {
      const manifest = document.versions[version]
      const row = {
        version,
        publishTimestamp: Math.floor(Date.parse(document.time?.[version]) / 1000),
        source: { type: 'npm' },
      }
      // engines.dsh 必须和包自己的声明一致；没声明就不写，DSH 会退回 peer 依赖检查
      if (manifest.engines?.dsh) row.engines = { dsh: manifest.engines.dsh }
      return row
    })
    .filter((row) => Number.isFinite(row.publishTimestamp))
  // parseMarketIndex 会自己按 SemVer 重排，这里仍按新到旧输出，方便人读
  return rows.sort((left, right) => right.publishTimestamp - left.publishTimestamp)
}

/**
 * 图标内联成 data URL：索引 spec 允许 ≤32 KiB 的内联图，卡片就不必多发一次请求。
 */
const iconDataUrl = () => {
  if (!existsSync(ICON)) throw new Error(`缺少图标：${ICON}（先由 icon.svg 渲染 180×180 PNG）`)
  const bytes = readFileSync(ICON)
  if (bytes.length > 32 * 1024) throw new Error(`图标超过 32 KiB 内联上限：${bytes.length} 字节`)
  return 'data:image/png;base64,' + bytes.toString('base64')
}

/**
 * 仓库里声明的截图清单 → 市场能直接用的 https 直链。
 *
 * screenshots.json 用的是仓库内相对路径（公开商店读同一份文件），索引这边
 * 必须换成绝对地址：catalogs.js 只收 `https://` 开头的条目。
 */
const screenshotUrls = () => {
  if (!existsSync(SCREENSHOTS)) return []
  const declared = JSON.parse(readFileSync(SCREENSHOTS, 'utf8'))
  if (!Array.isArray(declared)) return []
  return declared
    .filter((item) => typeof item === 'string' && item !== '' && !/\.\.?\//.test(item))
    .slice(0, SCREENSHOT_LIMIT)
    .map((item) => SCREENSHOT_BASE + item.replace(/^\/+/, ''))
}

const buildIndex = async () => {
  const response = await fetch(`https://registry.npmjs.org/${encodeURIComponent(PACKAGE)}`)
  if (!response.ok) throw new Error(`registry 返回 ${response.status}`)
  const document = await response.json()
  const versions = versionsOf(document)
  if (versions.length === 0) throw new Error('registry 里没有声明 dsh.bundle 的版本')
  return {
    format: 1,
    title: INDEX_TITLE,
    description: INDEX_DESCRIPTION,
    plugins: [
      {
        name: PACKAGE,
        title: { en: 'Code workspace', zh: '代码工作区' },
        description: {
          en: 'Turns the centre area into a code workspace: a workspace file tree, editor tabs, a live-updating source view with syntax colours, LSP navigation and a screenshot editor. The left navigation column hides while it is open; ⌘1 returns to the conversation and ⌘2 reopens the workspace.',
          zh: '把中央区域切成代码工作区：工作区文件树、编辑标签页、带语法高亮的实时源码、LSP 跳转与截图编辑器。打开时自动收起左侧导航栏，⌘1 回对话、⌘2 再进工作区。',
        },
        icon: iconDataUrl(),
        author: 'simons-jiang',
        homepage: 'https://github.com/simons-jiang/dsh-ide-window#readme',
        repository: { url: 'https://github.com/simons-jiang/dsh-ide-window' },
        ...(screenshotUrls().length === 0 ? {} : { screenshots: screenshotUrls() }),
        versions,
      },
    ],
  }
}

const index = await buildIndex()
// 两个空格缩进 + 末尾换行：仓库里的 JSON 一律这个形状，diff 才好看
const text = JSON.stringify(index, null, 2) + '\n'
if (process.argv.includes('--check')) {
  const current = existsSync(OUTPUT) ? readFileSync(OUTPUT, 'utf8') : ''
  if (current !== text) throw new Error('market/index.json 已过期，重跑 node tools/gen-market-index.mjs')
  console.log(`market/index.json 是最新的（${index.plugins[0].versions.length} 个版本）`)
} else {
  writeFileSync(OUTPUT, text)
  console.log(`已写入 market/index.json（${index.plugins[0].versions.length} 个版本，${Buffer.byteLength(text)} 字节）`)
}
