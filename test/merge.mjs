/**
 * 三方合并模型：hunk 拆分、冲突分组、结果拼装。
 *
 * 直接加载客户端片段里的纯函数，不碰浏览器；重点是「插入型 change 不能
 * 在结果拼装时原地重复」这个曾经把数组撑爆的回归。
 */
import { readFileSync } from 'node:fs'

const source = readFileSync(new URL('../src/client/41-merge.js', import.meta.url), 'utf8')
const { ideMergeHunks, ideMergePlan, ideMergeResult } = new Function(
  `${source}\nreturn { ideMergeHunks, ideMergePlan, ideMergeResult }`,
)()

let failures = 0
const check = (condition, name, detail) => {
  if (condition) console.log(`  ✓ ${name}`)
  else {
    failures += 1
    console.log(`  ✗ ${name}${detail === undefined ? '' : ` — ${detail}`}`)
  }
}
const equal = (actual, expected, name) => check(
  JSON.stringify(actual) === JSON.stringify(expected),
  name,
  `expected ${JSON.stringify(expected)}, got ${JSON.stringify(actual)}`,
)
const lines = (text) => text.split('\n')

// ── hunk 拆分 ───────────────────────────────────────────────────────
{
  const hunks = ideMergeHunks(lines('a\nb\nc'), lines('a\nB\nc\nd'))
  equal(hunks, [{ baseStart: 1, baseEnd: 2, sideStart: 1, sideEnd: 2 }, { baseStart: 3, baseEnd: 3, sideStart: 3, sideEnd: 4 }], 'a replacement and a trailing insertion are separate hunks')
}

// ── 冲突分组 ───────────────────────────────────────────────────────
{
  const plan = ideMergePlan(lines('a\nb\nc\nd\ne'), lines('A\nb\nC\nd\ne'), lines('X\nb\nY\nd\ne'))
  equal(plan.groups.map((group) => group.conflict), [true, true], 'two separated overlapping changes are two conflict groups')
  equal(plan.groups[0].oursLines, ['A'], 'the first ours side line is kept')
  equal(plan.groups[1].theirsLines, ['Y'], 'the second theirs side line is kept')
}

// ── 非冲突插入必须只出现一次 ───────────────────────────────────────
{
  const base = lines('class X {\n  int a = 0;\n  int b = 1;\n  int c = 2;\n}')
  const ours = lines('class X {\n  int a = 10;\n  int b = 1;\n  int local = 3;\n  int c = 2;\n}')
  const theirs = lines('class X {\n  int a = 20;\n  int b = 1;\n  int c = 2;\n  int remote = 4;\n}')
  const plan = ideMergePlan(base, ours, theirs)
  const applied = {}
  for (const group of plan.groups) if (!group.conflict) applied[group.id] = true
  const result = ideMergeResult(plan, {}, applied)
  equal(result.lines, [
    'class X {',
    '  int a = 0;',
    '  int b = 1;',
    '  int local = 3;',
    '  int c = 2;',
    '  int remote = 4;',
    '}',
  ], 'non-conflicting insertions appear once and keep base order')
  equal(result.ranges, [{ start: 1, end: 2, groupId: 'g0' }], 'the untouched conflict keeps a red range')
  equal(result.origins, [], 'non-conflicting applied changes do not produce provenance frames')
}

// ── 两侧接受时按点击顺序堆叠 ───────────────────────────────────────
{
  const plan = ideMergePlan(lines('a\nb\nc'), lines('a\nB\nc'), lines('a\nT\nc'))
  const result = ideMergeResult(plan, { g0: ['theirs', 'ours'] }, {})
  equal(result.lines, ['a', 'T', 'B', 'c'], 'the second accepted side is appended below')
  equal(result.origins, [
    { start: 1, end: 2, groupId: 'g0', side: 'theirs' },
    { start: 2, end: 3, groupId: 'g0', side: 'ours' },
  ], 'each accepted side keeps its own result range for provenance frames')
}

// ── 两侧都忽略时保留 base ─────────────────────────────────────────
{
  const plan = ideMergePlan(lines('a\nb\nc'), lines('a\nB\nc'), lines('a\nT\nc'))
  const result = ideMergeResult(plan, { g0: [] }, {})
  equal(result.lines, ['a', 'b', 'c'], 'ignoring both sides keeps the base line')
  equal(result.ranges, [], 'an ignored conflict is not red')
}

// ── add/add：base 为空 ────────────────────────────────────────────
{
  const plan = ideMergePlan([], lines('local'), lines('remote'))
  equal(plan.groups.length, 1, 'add/add produces one group')
  equal(plan.groups[0].conflict, true, 'add/add is a conflict')
  equal(ideMergeResult(plan, { g0: ['ours'] }, {}).lines, ['local'], 'accepting ours inserts its line')
}

// ── 零长度冲突不能卡住拼装 ───────────────────────────────────────
{
  const plan = ideMergePlan(lines('a\nc'), lines('a\nX\nc'), lines('a\nY\nc'))
  equal(plan.groups[0].baseStart === 1 && plan.groups[0].baseEnd === 1, true, 'a same-point insertion conflict has a zero-length base range')
  const result = ideMergeResult(plan, {}, {})
  equal(result.lines, ['a', 'c'], 'an unresolved zero-length conflict keeps the base text')
  equal(result.ranges, [{ start: 1, end: 1, groupId: 'g0' }], 'an unresolved zero-length conflict still reports its range')
  equal(ideMergeResult(plan, { g0: ['ours'] }, {}).lines, ['a', 'X', 'c'], 'accepting a zero-length conflict cannot loop either')

  const tail = ideMergePlan(lines('a'), lines('a\nX'), lines('a\nY'))
  equal(tail.groups[0].baseEnd, 1, 'an insertion conflict at the end of the file is a zero-length group')
  const tailResult = ideMergeResult(tail, {}, {})
  equal(tailResult.lines, ['a'], 'an unresolved conflict at EOF keeps the base text')
  equal(tailResult.ranges, [{ start: 1, end: 1, groupId: 'g0' }], 'an unresolved conflict at EOF is still reportable')
}

// ── 传递合并组要保留两侧未改动的行 ───────────────────────────────
{
  const base = lines('a\nb\nc\nd\ne\nf\ng')
  const ours = lines('a\nB\nc\nd\nE\nf\ng')
  const theirs = lines('a\nT\ng')
  const plan = ideMergePlan(base, ours, theirs)
  equal(plan.groups.length, 1, 'a large hunk overlapping two small hunks is one conflict group')
  equal(plan.groups[0].oursLines, ['B', 'c', 'd', 'E', 'f'], 'the ours slice includes unchanged lines between its hunks')
  const result = ideMergeResult(plan, { g0: ['ours'] }, {})
  equal(result.lines, ours, 'accepting ours restores the whole ours version, not only its changed lines')
}

// ── 插入点与另一侧修改区起点相同会归入冲突组 ─────────────────────
{
  const plan = ideMergePlan(lines('a\nb\nc'), lines('a\nB\nc'), lines('a\nX\nb\nc'))
  equal(plan.groups.length, 1, 'an insertion at the start of another change is not a second non-conflict group')
  equal(plan.groups[0].conflict, true, 'that boundary case is a conflict')
  equal(plan.groups[0].theirsLines, ['X', 'b'], 'the theirs slice starts with the inserted line and keeps the edited line')
  equal(ideMergeResult(plan, { g0: ['ours'] }, {}).lines, ['a', 'B', 'c'], 'accepting ours keeps the local edit')
  equal(ideMergeResult(plan, { g0: ['theirs'] }, {}).lines, ['a', 'X', 'b', 'c'], 'accepting theirs keeps the insertion and remote line')
}

if (failures > 0) {
  console.error(`${failures} merge check(s) failed`)
  process.exit(1)
}
console.log('all merge checks passed')
