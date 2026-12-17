/**
 * 三方合并模型（base / 本地 / 远程）。
 *
 * 这里的模型刻意不复用宿主返回的冲突块：IDEA 的 Merge Revisions 是按
 * base 行槽工作的，左右栏每个 change 都能单独接受/忽略，中间结果是
 * base 加上被接受的 change。把两侧相对 base 的行级 hunk 求出来，重叠
 * 的 hunk 归成一个冲突组，不重叠的 hunk 是普通的 change。
 */

/** 大文件 LCS 上限（格数）；超过后退化成整文件一个 hunk，界面仍可用。 */
const IDE_MERGE_DP_LIMIT = 2_000_000

/** 求 base → side 的编辑操作；只返回 hunk，不生成行级颜色。 */
function ideMergeHunks(baseLines, sideLines) {
  const n = baseLines.length
  const m = sideLines.length
  if (n === 0) {
    return [{ baseStart: 0, baseEnd: 0, sideStart: 0, sideEnd: m }]
  }
  if (m === 0) {
    return [{ baseStart: 0, baseEnd: n, sideStart: 0, sideEnd: 0 }]
  }
  if (n * m > IDE_MERGE_DP_LIMIT) {
    return [{ baseStart: 0, baseEnd: n, sideStart: 0, sideEnd: m }]
  }
  const width = m + 1
  const dp = new Uint32Array((n + 1) * width)
  for (let i = n - 1; i >= 0; i -= 1) {
    const row = i * width
    const next = (i + 1) * width
    for (let j = m - 1; j >= 0; j -= 1) {
      dp[row + j] = baseLines[i] === sideLines[j]
        ? dp[next + j + 1] + 1
        : Math.max(dp[next + j], dp[row + j + 1])
    }
  }
  const ops = []
  let i = 0
  let j = 0
  while (i < n && j < m) {
    if (baseLines[i] === sideLines[j]) {
      ops.push({ kind: 'equal' })
      i += 1
      j += 1
    } else if (dp[(i + 1) * width + j] >= dp[i * width + j + 1]) {
      ops.push({ kind: 'del' })
      i += 1
    } else {
      ops.push({ kind: 'add' })
      j += 1
    }
  }
  while (i < n) {
    ops.push({ kind: 'del' })
    i += 1
  }
  while (j < m) {
    ops.push({ kind: 'add' })
    j += 1
  }

  const hunks = []
  let basePos = 0
  let sidePos = 0
  let k = 0
  while (k < ops.length) {
    if (ops[k].kind === 'equal') {
      basePos += 1
      sidePos += 1
      k += 1
      continue
    }
    const baseStart = basePos
    const sideStart = sidePos
    while (k < ops.length && ops[k].kind !== 'equal') {
      if (ops[k].kind === 'del') basePos += 1
      else sidePos += 1
      k += 1
    }
    hunks.push({ baseStart, baseEnd: basePos, sideStart, sideEnd: sidePos })
  }
  return hunks
}

/** 两个 hunk 在 base 坐标里是否重叠（插入点也算）。 */
function ideMergeHunksOverlap(a, b) {
  if (a.baseStart === a.baseEnd && b.baseStart === b.baseEnd) {
    return a.baseStart === b.baseStart
  }
  if (a.baseStart === a.baseEnd) {
    return a.baseStart >= b.baseStart && a.baseStart < b.baseEnd
  }
  if (b.baseStart === b.baseEnd) {
    return b.baseStart >= a.baseStart && b.baseStart < a.baseEnd
  }
  return a.baseStart < b.baseEnd && b.baseStart < a.baseEnd
}

/**
 * One side's line boundary for a base line boundary.
 *
 * A transitive conflict group can span several hunks with unchanged lines
 * between them. Slicing only the hunks loses those lines; mapping both edges
 * through the hunks and slicing the side file keeps them.
 */
function ideMergeSideBoundary(hunks, boundary, upper = false) {
  let basePos = 0
  let sidePos = 0
  for (const hunk of hunks) {
    if (hunk.baseEnd < boundary) {
      basePos = hunk.baseEnd
      sidePos = hunk.sideEnd
      continue
    }
    if (hunk.baseStart > boundary) break
    if (hunk.baseStart === boundary) {
      if (hunk.baseStart === hunk.baseEnd) return upper ? hunk.sideEnd : hunk.sideStart
      return hunk.sideStart
    }
    if (boundary === hunk.baseEnd) return hunk.sideEnd
    if (boundary < hunk.baseEnd) return hunk.sideStart + (boundary - hunk.baseStart)
  }
  return sidePos + (boundary - basePos)
}

/**
 * 生成合并计划。
 *
 * 返回 `{groups}`，每个 group：
 * - `conflict`：是否两侧都改了同一段；
 * - `baseStart/baseEnd`：在 base 里的范围；
 * - `oursLines/theirsLines`：这个组里该侧要放进去的行；
 * - `oursHunks/theirsHunks`：原始 hunk，供左右栏定位按钮。
 */
function ideMergePlan(baseLines, oursLines, theirsLines) {
  const oursHunks = ideMergeHunks(baseLines, oursLines).map((hunk, index) => ({ ...hunk, id: `o${index}`, side: 'ours' }))
  const theirsHunks = ideMergeHunks(baseLines, theirsLines).map((hunk, index) => ({ ...hunk, id: `t${index}`, side: 'theirs' }))
  const all = [...oursHunks, ...theirsHunks]
  const parent = all.map((_, index) => index)
  const find = (x) => {
    let root = x
    while (parent[root] !== root) root = parent[root]
    while (parent[x] !== x) {
      const next = parent[x]
      parent[x] = root
      x = next
    }
    return root
  }
  const union = (a, b) => {
    const ra = find(a)
    const rb = find(b)
    if (ra !== rb) parent[rb] = ra
  }
  for (let i = 0; i < oursHunks.length; i += 1) {
    for (let j = 0; j < theirsHunks.length; j += 1) {
      if (ideMergeHunksOverlap(oursHunks[i], theirsHunks[j])) {
        union(i, oursHunks.length + j)
      }
    }
  }
  const buckets = new Map()
  all.forEach((hunk, index) => {
    const root = find(index)
    if (!buckets.has(root)) buckets.set(root, [])
    buckets.get(root).push(hunk)
  })
  const groups = [...buckets.values()].map((hunks, index) => {
    const ours = hunks.filter((hunk) => hunk.side === 'ours').sort((a, b) => a.sideStart - b.sideStart)
    const theirs = hunks.filter((hunk) => hunk.side === 'theirs').sort((a, b) => a.sideStart - b.sideStart)
    const baseStart = Math.min(...hunks.map((hunk) => hunk.baseStart))
    const baseEnd = Math.max(...hunks.map((hunk) => hunk.baseEnd))
    const oursStart = ideMergeSideBoundary(oursHunks, baseStart)
    const oursEnd = ideMergeSideBoundary(oursHunks, baseEnd, true)
    const theirsStart = ideMergeSideBoundary(theirsHunks, baseStart)
    const theirsEnd = ideMergeSideBoundary(theirsHunks, baseEnd, true)
    return {
      id: `g${index}`,
      conflict: ours.length > 0 && theirs.length > 0,
      baseStart,
      baseEnd,
      oursHunks: ours,
      theirsHunks: theirs,
      oursLines: oursLines.slice(oursStart, oursEnd),
      theirsLines: theirsLines.slice(theirsStart, theirsEnd),
    }
  }).sort((a, b) => a.baseStart - b.baseStart)
  groups.forEach((group, index) => { group.id = `g${index}` })
  return { groups, baseLines }
}

/**
 * 按决策生成结果行，并给出仍未解决、需要在中间栏标红的行区间。
 *
 * - `decisions[groupId]` 未定义 = 没碰过；`[]` = 两侧都忽略（保留 base）；
 *   数组 = 按点击顺序放进结果的侧；
 * - `applied` 是非冲突 group 的“应用”集合。
 */
function ideMergeResult(plan, decisionMap, applied) {
  const groups = plan.groups
  const decisions = decisionMap ?? {}
  const appliedMap = applied ?? {}
  const replacements = new Map()
  for (const group of groups) {
    if (group.conflict) {
      const sides = decisions[group.id]
      if (sides === undefined || sides.length === 0) {
        if (sides === undefined) continue
        continue
      }
      const segments = sides.map((side) => ({
        side,
        lines: side === 'ours' ? group.oursLines : group.theirsLines,
      }))
      const lines = segments.flatMap((segment) => segment.lines)
      replacements.set(group.baseStart, { end: group.baseEnd, lines, segments, groupId: group.id })
    } else if (appliedMap[group.id] === true) {
      const lines = group.oursHunks.length > 0 ? group.oursLines : group.theirsLines
      replacements.set(group.baseStart, { end: group.baseEnd, lines })
    }
  }
  const starts = new Map()
  for (const group of groups) {
    if (group.conflict && decisions[group.id] === undefined) starts.set(group.baseStart, group)
  }

  const lines = []
  const ranges = []
  const origins = []
  const baseLines = plan.baseLines ?? []
  const used = new Set()
  let i = 0
  const applyAt = (position) => {
    const replacement = replacements.get(position)
    if (replacement === undefined || used.has(position)) return false
    used.add(position)
    if (replacement.segments === undefined) {
      lines.push(...replacement.lines)
    } else {
      for (const segment of replacement.segments) {
        if (segment.lines.length === 0) continue
        const start = lines.length
        lines.push(...segment.lines)
        origins.push({ start, end: lines.length, groupId: replacement.groupId, side: segment.side })
      }
    }
    i = replacement.end
    return true
  }
  while (i < baseLines.length) {
    if (applyAt(i)) continue
    const group = starts.get(i)
    if (group !== undefined) {
      const start = lines.length
      for (let row = group.baseStart; row < group.baseEnd; row += 1) lines.push(baseLines[row])
      ranges.push({ start, end: lines.length, groupId: group.id })
      if (group.baseEnd > group.baseStart) {
        i = group.baseEnd
        continue
      }
      // A zero-length insertion conflict has no base line to skip; the range
      // above records it, then the loop must still consume the current line.
    }
    lines.push(baseLines[i])
    i += 1
  }
  applyAt(baseLines.length)
  const trailing = starts.get(baseLines.length)
  if (trailing !== undefined) {
    ranges.push({ start: lines.length, end: lines.length, groupId: trailing.id })
  }
  return { lines, ranges, origins }
}

/** 结果相对本地文件的 diff，供中间栏染新增/修改色。 */
function ideMergeResultDiff(oursLines, resultLines) {
  return ideLineDiff(oursLines, resultLines)
}
