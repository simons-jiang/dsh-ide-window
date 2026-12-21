/**
 * Git 分支面板的两个部分：解析器与真实仓库上的动作。
 *
 * 解析器是纯函数，用 git 自己的输出形状做夹具；动作在临时仓库里跑一遍
 * 提交 / 切分支 / 合并 / 推送 / 更新，最后用一次冲突确认「中止合并」真的
 * 把仓库从合并中拉出来。测试不碰任何真实项目。
 */
import { spawnSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { diffWorkspace, gitCommand, parseBranchStatus, parseConflictMarkers, parseGitBranches, parseGitHistory, routeChangesWorkspace } from '../index.js'

let failures = 0
const ok = (name) => console.log(`  ✓ ${name}`)
const bad = (name, detail) => {
  failures += 1
  console.log(`  ✗ ${name}${detail === undefined ? '' : ` — ${detail}`}`)
}
const check = (condition, name, detail) => {
  if (condition) ok(name)
  else bad(name, detail)
}
const equal = (actual, expected, name) => check(actual === expected, name, JSON.stringify(actual))

// ── 解析 porcelain v2 的 # 头 ──────────────────────────────────────
{
  const info = parseBranchStatus([
    '# branch.oid 1111111111111111111111111111111111111111',
    '# branch.head main',
    '# branch.upstream origin/main',
    '# branch.ab +2 -3',
  ].join('\n'))
  equal(info.branch, 'main', 'a normal branch keeps its name')
  equal(info.upstream, 'origin/main', 'the upstream is read verbatim')
  equal(info.ahead, 2, 'ahead comes from +N')
  equal(info.behind, 3, 'behind comes from -M')
  check(info.detached !== true, 'a normal branch is not detached')
}

{
  const info = parseBranchStatus([
    '# branch.oid 2222222222222222222222222222222222222222',
    '# branch.head (detached)',
  ].join('\n'))
  check(info.detached === true, 'a detached HEAD is marked')
  equal(info.branch, '', 'a detached HEAD has no branch name')
  equal(info.upstream, '', 'a detached HEAD has no upstream')
}

{
  const info = parseBranchStatus('# branch.oid 3333\n# branch.head feature/x\n')
  equal(info.branch, 'feature/x', 'a slash branch name survives')
  equal(info.upstream, '', 'no upstream line leaves the field empty')
  equal(info.ahead, 0, 'no ab line means zero ahead')
}

// ── 解析 for-each-ref 的分支列表 ───────────────────────────────────
{
  const rows = parseGitBranches([
    'refs/heads/main\tmain\torigin/main\tabc1234\t2026-12-10\t*\t[ahead 2, behind 1]',
    'refs/heads/feature/x\tfeature/x\t\tdef5678\t2026-12-09\t\t',
    'refs/remotes/origin/main\torigin/main\t\tabc1234\t2026-12-10\t\t',
    'refs/remotes/origin/HEAD\torigin/HEAD\t\tabc1234\t2026-12-10\t\t',
  ].join('\n'))
  equal(rows.length, 3, 'the symbolic origin/HEAD row is skipped')
  check(rows[0].current === true && rows[0].kind === 'local', 'the current local branch is marked', JSON.stringify(rows[0]))
  check(rows[0].ahead === 2 && rows[0].behind === 1, 'ahead/behind are read from upstream:track', JSON.stringify(rows[0]))
  check(rows[1].kind === 'local' && rows[1].upstream === '', 'a branch without upstream keeps an empty field', JSON.stringify(rows[1]))
  check(rows[1].ahead === 0 && rows[1].behind === 0, 'a branch without tracking counts defaults to zero', JSON.stringify(rows[1]))
  check(rows[2].kind === 'remote' && rows[2].name === 'origin/main', 'a remote branch is kept with its remote prefix', JSON.stringify(rows[2]))
}

// ── 提交历史解析 ──────────────────────────────────────────────────
{
  const rows = parseGitHistory('h1\x1fp1 p2\x1fAlice\x1f1700000000\x1fHEAD -> main, origin/main\x1fsubject\x1e\nh2\x1f\x1fBob\x1f1699999999\x1f\x1fsecond\x1e')
  equal(rows.length, 2, 'two history records are parsed')
  equal(rows[0].hash, 'h1', 'the full commit hash is kept')
  equal(rows[0].parents.length, 2, 'merge parents are split')
  check(rows[0].refs.includes('HEAD -> main'), 'decorations are kept as ref chips', JSON.stringify(rows[0].refs))
  equal(rows[1].parents.length, 0, 'a root commit has no parents')
}

// ── 冲突标记解析 ──────────────────────────────────────────────────
{
  const segments = parseConflictMarkers('a\n<<<<<<< HEAD\nours\n=======\ntheirs\n>>>>>>> main\ntail\n')
  equal(segments.length, 3, 'a conflict splits the file into text / conflict / text')
  equal(segments[0].lines.join(','), 'a', 'the text before the conflict is kept')
  const block = segments[1]
  check(block.type === 'conflict' && block.id === 1, 'the conflict block is numbered', JSON.stringify(block))
  equal(block.oursLines.join(','), 'ours', 'the local side is read')
  equal(block.theirsLines.join(','), 'theirs', 'the remote side is read')
  equal(block.startLine, 2, 'the block knows where it starts')
  equal(block.endLine, 6, 'the block knows where it ends')
}

{
  const segments = parseConflictMarkers('<<<<<<< HEAD\nours\n||||||| base\nbase\n=======\ntheirs\n>>>>>>> x\n')
  const block = segments[0]
  equal(block.baseLines.join(','), 'base', 'a diff3 conflict keeps the base section')
  equal(block.oursLines.join(','), 'ours', 'diff3 still reads the local side')
}

{
  const text = '<<<<<<< HEAD\nours without end'
  const segments = parseConflictMarkers(text)
  equal(segments.length, 1, 'an unterminated marker stays one text segment')
  check(segments[0].type === 'text' && segments[0].lines.join('\n') === text, 'the original text is not lost')
}

// ── 权限：只有 info 是只读 ────────────────────────────────────────
check(routeChangesWorkspace('/dsh-ide/git', { action: 'info' }) === false, 'reading git status is not a write')
check(routeChangesWorkspace('/dsh-ide/git', {}) === false, 'a missing action defaults to info')
check(routeChangesWorkspace('/dsh-ide/git', { action: 'commit' }) === true, 'committing is a write')
check(routeChangesWorkspace('/dsh-ide/git', { action: 'switch' }) === true, 'switching branches is a write')
check(routeChangesWorkspace('/dsh-ide/git', { action: 'update-branch' }) === true, 'updating another branch is a write')
check(routeChangesWorkspace('/dsh-ide/git', { action: 'history' }) === false, 'reading Git history is not a write')
check(routeChangesWorkspace('/dsh-ide/git', { action: 'commit-detail' }) === false, 'reading a commit detail is not a write')

// ── 真实仓库上的动作 ───────────────────────────────────────────────
const base = mkdtempSync(join(tmpdir(), 'dsh-ide-git-'))
const repo = join(base, 'repo')
const other = join(base, 'other')
const remote = join(base, 'remote.git')
mkdirSync(repo)

const git = (args, cwd = repo) => {
  const result = spawnSync('git', args, { cwd, encoding: 'utf8' })
  if (result.status !== 0) {
    throw new Error(`git ${args.join(' ')} failed: ${result.stderr.trim()}${result.stdout.trim()}`)
  }
  return result.stdout.trim()
}
const fails = async (promise) => {
  try {
    await promise
    return undefined
  } catch (error) {
    return error
  }
}

try {
  git(['init', '-q'])
  git(['config', 'user.email', 'test@example.com'])
  git(['config', 'user.name', 'Test'])
  writeFileSync(join(repo, 'a.txt'), 'one\n')
  git(['add', '.'])
  git(['commit', '-qm', 'init'])

  const info = await gitCommand({ workspaceRoot: repo, action: 'info' })
  const main = info.branch
  check(info.repo === true && main !== '', 'a repository reports its branch', JSON.stringify({ repo: info.repo, branch: info.branch }))
  equal(info.dirty, 0, 'a clean tree reports no files')
  check(info.branches.some((row) => row.current === true && row.name === main), 'the branch list marks the current branch')
  equal(info.lastCommit?.subject, 'init', 'the last commit subject is returned')
  const history = await gitCommand({ workspaceRoot: repo, action: 'history', limit: 10 })
  check(Array.isArray(history.commits) && history.commits.length > 0, 'history returns commits', JSON.stringify(history.commits))
  const firstCommit = history.commits[history.commits.length - 1]
  const detail = await gitCommand({ workspaceRoot: repo, action: 'commit-detail', hash: firstCommit.hash })
  check(Array.isArray(detail.files) && detail.files.some((file) => file.path === 'a.txt'), 'commit detail lists changed files', JSON.stringify(detail.files))
  const unknownHistory = await fails(gitCommand({ workspaceRoot: repo, action: 'history', ref: 'refs/heads/does-not-exist' }))
  equal(unknownHistory?.code, 'git-unknown-ref', 'an unknown history ref is refused')

  // 只提交选中的文件：另一个未跟踪文件必须留在工作区。
  writeFileSync(join(repo, 'a.txt'), 'one changed\n')
  writeFileSync(join(repo, 'b.txt'), 'two\n')
  const selected = await gitCommand({ workspaceRoot: repo, action: 'commit', message: 'feat: 只提交 a', paths: ['a.txt'] })
  check(typeof selected.sha === 'string' && selected.sha !== '', 'a commit returns its short sha', selected.sha)
  equal(selected.info.dirty, 1, 'the unselected file stays uncommitted')
  check(readFileSync(join(repo, 'b.txt'), 'utf8') === 'two\n', 'the unselected file keeps its bytes')

  const second = await gitCommand({ workspaceRoot: repo, action: 'commit', message: 'feat: 加上 b', paths: ['b.txt'] })
  equal(second.info.dirty, 0, 'committing the rest leaves a clean tree')

  // 新建分支（先不切）与切换。
  const created = await gitCommand({ workspaceRoot: repo, action: 'create-branch', name: 'feature/git-test', checkout: false })
  equal(created.info.branch, main, 'creating without checkout keeps the current branch')
  check(created.info.branches.some((row) => row.name === 'feature/git-test'), 'the new branch is in the list')
  const switched = await gitCommand({ workspaceRoot: repo, action: 'switch', name: 'feature/git-test' })
  equal(switched.info.branch, 'feature/git-test', 'switching adopts the branch')

  // 在功能分支上提交，再合并回主分支。
  writeFileSync(join(repo, 'c.txt'), 'from feature\n')
  await gitCommand({ workspaceRoot: repo, action: 'commit', message: 'feat: 功能分支', paths: ['c.txt'] })
  const back = await gitCommand({ workspaceRoot: repo, action: 'switch', name: main })
  equal(back.info.branch, main, 'switching back works')
  const merged = await gitCommand({ workspaceRoot: repo, action: 'merge', name: 'feature/git-test' })
  check(merged.info.files.length === 0, 'the merge leaves no conflict files')
  check(readFileSync(join(repo, 'c.txt'), 'utf8') === 'from feature\n', 'the merged file is on disk')

  // 还没发布的分支要能列出「将要发布」的提交。
  const toPublish = await gitCommand({ workspaceRoot: repo, action: 'info' })
  equal(toPublish.upstream, '', 'the new branch has no upstream yet')
  check(toPublish.outgoing.some((row) => row.subject === 'feat: 功能分支'),
    'a branch without upstream lists its commits for publishing', JSON.stringify(toPublish.outgoing.map((row) => row.subject)))

  // 推送到本地裸仓库：第一次发布、之后普通推送。
  git(['init', '--bare', '-q', remote], base)
  git(['remote', 'add', 'origin', remote])
  await gitCommand({ workspaceRoot: repo, action: 'switch', name: 'feature/git-test' })
  const published = await gitCommand({ workspaceRoot: repo, action: 'push', setUpstream: true })
  check(published.published === true, 'a branch without upstream is published')
  equal(published.info.outgoing.length, 0, 'a published branch has nothing left to publish')
  equal(published.info.upstream, 'origin/feature/git-test', 'publishing sets the upstream')
  writeFileSync(join(repo, 'd.txt'), 'push me\n')
  await gitCommand({ workspaceRoot: repo, action: 'commit', message: 'feat: 再推一次', paths: ['d.txt'] })
  const pushed = await gitCommand({ workspaceRoot: repo, action: 'push' })
  equal(pushed.published, false, 'a branch with upstream uses a normal push')

  // 分支菜单推另一个本地分支：不需要先切过去。
  const otherPush = await gitCommand({ workspaceRoot: repo, action: 'push', branch: main, setUpstream: true })
  equal(otherPush.branch, main, 'pushing a named local branch targets that branch')
  equal(otherPush.published, true, 'a named branch without upstream is published')
  equal(otherPush.info.branch, 'feature/git-test', 'pushing a named branch keeps the current branch checked out')

  // 另一个克隆推进远端，回到原仓库「更新项目」。
  git(['clone', '-q', '--branch', 'feature/git-test', remote, other], base)
  git(['config', 'user.email', 'test@example.com'], other)
  git(['config', 'user.name', 'Test'], other)
  writeFileSync(join(other, 'e.txt'), 'from other\n')
  git(['add', '.'], other)
  git(['commit', '-qm', 'feat: 远端提交'], other)
  git(['push', '-q', 'origin', 'feature/git-test'], other)
  const stale = await gitCommand({ workspaceRoot: repo, action: 'info' })
  equal(stale.behind, 0, 'info alone does not fetch, so the count is still stale')
  const behind = (await gitCommand({ workspaceRoot: repo, action: 'fetch' })).info
  equal(behind.behind, 1, 'fetching shows one incoming commit')
  check(behind.incoming.length === 1 && behind.incoming[0].subject === 'feat: 远端提交', 'the incoming commit is listed', JSON.stringify(behind.incoming))
  // 非当前分支直接更新：只快进，不切换工作区；当前分支必须先走「更新项目」。
  git(['branch', 'stale-branch', 'feature/git-test'], repo)
  git(['branch', '--set-upstream-to=origin/feature/git-test', 'stale-branch'], repo)
  const currentUpdate = await fails(gitCommand({ workspaceRoot: repo, action: 'update-branch', branch: 'feature/git-test' }))
  equal(currentUpdate?.code, 'git-current-branch-update', 'the current branch is not updated through update-branch')
  const branchUpdate = await gitCommand({ workspaceRoot: repo, action: 'update-branch', branch: 'stale-branch' })
  equal(branchUpdate.updated, true, 'a non-current branch is fast-forwarded')
  equal(branchUpdate.branch, 'stale-branch', 'the updated branch name is returned')
  equal(branchUpdate.behind, 1, 'the update reports the incoming count it pulled')
  equal(branchUpdate.info.branch, 'feature/git-test', 'updating another branch keeps the current branch checked out')
  const staleHead = git(['rev-parse', '--short', 'stale-branch'], repo).trim()
  const upstreamHead = git(['rev-parse', '--short', 'origin/feature/git-test'], repo).trim()
  equal(staleHead, upstreamHead, 'the non-current branch now points at its upstream')
  const staleRow = branchUpdate.info.branches.find((row) => row.name === 'stale-branch')
  equal(staleRow?.behind, 0, 'the updated branch reports no remaining incoming commits')
  const currentBehind = branchUpdate.info.branches.find((row) => row.name === 'feature/git-test')
  equal(currentBehind?.behind, 1, 'the current branch still shows its incoming commit')
  // 非当前分支本地也有提交时，做一次不切换工作区的三方合并。
  const featureTree = git(['rev-parse', 'feature/git-test^{tree}'])
  const featureHead = git(['rev-parse', 'feature/git-test'])
  const localOnly = git(['commit-tree', featureTree, '-p', featureHead, '-m', 'test: local-only commit'])
  git(['branch', 'diverged-branch', localOnly])
  git(['branch', '--set-upstream-to=origin/feature/git-test', 'diverged-branch'])
  const mergedUpdate = await gitCommand({ workspaceRoot: repo, action: 'update-branch', branch: 'diverged-branch' })
  equal(mergedUpdate.merged, true, 'a diverged non-current branch is merged without checkout')
  equal(mergedUpdate.behind, 1, 'a diverged branch update also reports its incoming count')
  const mergedParents = git(['rev-list', '--parents', '-n', '1', 'diverged-branch']).split(' ').length - 1
  equal(mergedParents, 2, 'the direct branch update creates a merge commit')
  equal(mergedUpdate.info.branch, 'feature/git-test', 'a diverged branch update keeps the current checkout')
  const pulled = await gitCommand({ workspaceRoot: repo, action: 'pull', strategy: 'merge' })
  equal(pulled.info.behind, 0, 'pulling clears the incoming count')
  check(readFileSync(join(repo, 'e.txt'), 'utf8') === 'from other\n', 'the pulled file lands in the workspace')

  // 冲突：两边改同一行，合并失败后中止。
  writeFileSync(join(repo, 'f.txt'), 'base\n')
  git(['add', '.'])
  git(['commit', '-qm', 'feat: 冲突基线'])
  git(['push', '-q', 'origin', 'feature/git-test'])
  // 让另一个克隆先跟上基线提交，否则它自己也推不上去。
  git(['pull', '-q', '--no-rebase'], other)
  writeFileSync(join(other, 'f.txt'), 'theirs\n')
  git(['add', '.'], other)
  git(['commit', '-qm', 'feat: 远端改 f'], other)
  git(['push', '-q', 'origin', 'feature/git-test'], other)
  writeFileSync(join(repo, 'f.txt'), 'mine\n')
  git(['add', '.'])
  git(['commit', '-qm', 'feat: 本地改 f'])
  const conflict = await fails(gitCommand({ workspaceRoot: repo, action: 'pull', strategy: 'merge' }))
  equal(conflict?.code, 'git-failed', 'a conflicting pull reports git-failed')
  equal(conflict?.details?.merging, true, 'the failure says the repository is merging')
  const aborted = await gitCommand({ workspaceRoot: repo, action: 'abort-merge' })
  equal(aborted.info.merging, false, 'abort-merge leaves no pending merge')

  // 解决冲突的完整流程：找到文件 → 读三份内容 → 写回结果 → 完成合并。
  const mergeConflict = await fails(gitCommand({ workspaceRoot: repo, action: 'merge', name: 'origin/feature/git-test' }))
  equal(mergeConflict?.details?.merging, true, 'a merge conflict reports the merge state')
  const conflicts = await gitCommand({ workspaceRoot: repo, action: 'conflicts' })
  equal(conflicts.files.length, 1, 'one conflicted file is listed')
  equal(conflicts.files[0].path, 'f.txt', 'the conflicted path is listed', JSON.stringify(conflicts.files))
  const details = await gitCommand({ workspaceRoot: repo, action: 'conflict', path: 'f.txt' })
  equal(details.resolved, false, 'the conflicted file is not resolved yet')
  const blocks = details.segments.filter((segment) => segment.type === 'conflict')
  equal(blocks.length, 1, 'the conflict block is found')
  check(blocks[0].oursLines.join('') === 'mine' && blocks[0].theirsLines.join('') === 'theirs',
    'the local and remote sides come from the index stages', JSON.stringify(blocks[0]))
  check(details.result.includes('<<<<<<<') && details.result.includes('>>>>>>>'),
    'the raw conflict text is available for the result pane')
  const resolved = await gitCommand({ workspaceRoot: repo, action: 'resolve', path: 'f.txt', text: 'resolved\n' })
  equal(resolved.remaining, 0, 'resolving the last file clears the unmerged count')
  const finished = await gitCommand({ workspaceRoot: repo, action: 'complete-merge' })
  equal(finished.completed, 'merge', 'complete-merge creates the merge commit')
  equal(finished.info.merging, false, 'the repository is no longer merging')
  equal(readFileSync(join(repo, 'f.txt'), 'utf8'), 'resolved\n', 'the resolved content is on disk')
  const noMerge = await fails(gitCommand({ workspaceRoot: repo, action: 'abort-merge' }))
  equal(noMerge?.code, 'git-no-merge', 'abort-merge reports when nothing is in progress')

  // 错误的参数都有稳定的错误码。
  const noMessage = await fails(gitCommand({ workspaceRoot: repo, action: 'commit', message: '  ', paths: ['a.txt'] }))
  equal(noMessage?.code, 'git-empty-message', 'an empty message is refused')
  const noPaths = await fails(gitCommand({ workspaceRoot: repo, action: 'commit', message: 'x', paths: [] }))
  equal(noPaths?.code, 'git-no-paths', 'an empty selection is refused')
  const unknown = await fails(gitCommand({ workspaceRoot: repo, action: 'switch', name: 'nope/nope' }))
  equal(unknown?.code, 'git-unknown-branch', 'an unknown branch is refused')
  const duplicate = await fails(gitCommand({ workspaceRoot: repo, action: 'create-branch', name: 'feature/git-test' }))
  equal(duplicate?.code, 'git-branch-exists', 'a duplicate branch is refused')
  const badName = await fails(gitCommand({ workspaceRoot: repo, action: 'create-branch', name: 'a b' }))
  equal(badName?.code, 'git-invalid-branch-name', 'a name with a space is refused')
  const notRepo = await fails(gitCommand({ workspaceRoot: base, action: 'info' }))
  check(notRepo === undefined, 'info on a non-repository is an empty answer, not an error')

  const outside = await fails(gitCommand({ workspaceRoot: repo, action: 'commit', message: 'x', paths: ['../etc/passwd'] }))
  equal(outside?.code, 'invalid-scope', 'a path outside the workspace is refused')
} finally {
  rmSync(base, { recursive: true, force: true })
}


// ── 冲突标记仍然存在时禁止提交/完成合并 ──────────────────────────
{
  const markerBase = mkdtempSync(join(tmpdir(), 'dsh-ide-git-markers-'))
  const markerRepo = join(markerBase, 'repo')
  const run = (args, cwd = markerRepo) => spawnSync('git', args, { cwd, encoding: 'utf8' })
  try {
    mkdirSync(markerRepo)
    run(['init', '-q'])
    run(['config', 'user.email', 'test@example.com'])
    run(['config', 'user.name', 'Test'])
    writeFileSync(join(markerRepo, 'f.txt'), 'base\n')
    run(['add', 'f.txt'])
    run(['commit', '-qm', 'base'])
    const main = run(['branch', '--show-current']).stdout.trim()
    run(['checkout', '-qb', 'feature'])
    writeFileSync(join(markerRepo, 'f.txt'), 'theirs\n')
    run(['commit', '-qam', 'theirs'])
    run(['checkout', '-q', main])
    writeFileSync(join(markerRepo, 'f.txt'), 'mine\n')
    run(['commit', '-qam', 'mine'])
    run(['merge', 'feature'])
    run(['add', 'f.txt'])
    const finishMarked = await fails(gitCommand({ workspaceRoot: markerRepo, action: 'complete-merge' }))
    equal(finishMarked?.code, 'git-conflict-markers', 'complete-merge refuses staged conflict markers')
    const commitMarked = await fails(gitCommand({
      workspaceRoot: markerRepo, action: 'commit', message: 'x', paths: ['f.txt'],
    }))
    equal(commitMarked?.code, 'git-conflict-markers', 'commit refuses conflict markers during a merge')

    // 已提交的改动没有工作区 diff；卡片打开文件时要回退到最近一次触碰该文件的提交。
    writeFileSync(join(markerRepo, 'history.txt'), 'one\ntwo\n')
    run(['add', 'history.txt'])
    run(['commit', '-qm', 'history baseline'])
    writeFileSync(join(markerRepo, 'history.txt'), 'one\ntwo changed\nthree\n')
    run(['commit', '-qam', 'history edit'])
    const cleanDiff = await diffWorkspace({ workspaceRoot: markerRepo, path: 'history.txt' })
    equal(cleanDiff.hunks.length, 0, 'a clean file has no working-tree hunks')
    const historyDiff = await diffWorkspace({ workspaceRoot: markerRepo, path: 'history.txt', historyFallback: true })
    equal(historyDiff.hunks[0]?.start, 2, 'historyFallback finds the last committed change line')
  } finally {
    rmSync(markerBase, { recursive: true, force: true })
  }
}

// ── 回滚选中的未提交文件 ──────────────────────────────────────────
{
  const rollbackBase = mkdtempSync(join(tmpdir(), 'dsh-ide-git-rollback-'))
  const rollbackRepo = join(rollbackBase, 'repo')
  const run = (args) => {
    const result = spawnSync('git', args, { cwd: rollbackRepo, encoding: 'utf8' })
    if (result.status !== 0) throw new Error(`git ${args.join(' ')} failed: ${result.stderr.trim()}`)
    return result.stdout.trim()
  }
  try {
    mkdirSync(rollbackRepo)
    run(['init', '-q'])
    run(['config', 'user.email', 'test@example.com'])
    run(['config', 'user.name', 'Test'])
    writeFileSync(join(rollbackRepo, 'a.txt'), 'one\n')
    writeFileSync(join(rollbackRepo, 'b.txt'), 'two\n')
    run(['add', '.'])
    run(['commit', '-qm', 'base'])

    writeFileSync(join(rollbackRepo, 'a.txt'), 'staged\n')
    run(['add', 'a.txt'])
    writeFileSync(join(rollbackRepo, 'a.txt'), 'working\n')
    writeFileSync(join(rollbackRepo, 'b.txt'), 'changed\n')
    writeFileSync(join(rollbackRepo, 'new.txt'), 'new\n')
    run(['add', 'new.txt'])
    writeFileSync(join(rollbackRepo, 'untracked.txt'), 'untracked\n')
    mkdirSync(join(rollbackRepo, 'newdir'))
    writeFileSync(join(rollbackRepo, 'newdir', 'child.txt'), 'child\n')

    const before = await gitCommand({ workspaceRoot: rollbackRepo, action: 'info' })
    equal(before.dirty, 5, 'rollback lists tracked, staged, and untracked changes')
    check(before.files.some((file) => file.path === 'newdir/'), 'an untracked directory is listed as one path')

    // 只回滚选中的 a.txt 和未跟踪文件，其余改动原样保留。
    const partial = await gitCommand({
      workspaceRoot: rollbackRepo, action: 'rollback', paths: ['a.txt', 'untracked.txt'],
    })
    equal(readFileSync(join(rollbackRepo, 'a.txt'), 'utf8'), 'one\n', 'rollback resets both index and worktree')
    check(!existsSync(join(rollbackRepo, 'untracked.txt')), 'rollback removes a selected untracked file')
    equal(readFileSync(join(rollbackRepo, 'b.txt'), 'utf8'), 'changed\n', 'rollback leaves an unselected file untouched')
    check(existsSync(join(rollbackRepo, 'new.txt')), 'rollback leaves an unselected staged addition')
    equal(partial.info.dirty, 3, 'rollback only clears the selected entries')

    const stale = await fails(gitCommand({
      workspaceRoot: rollbackRepo, action: 'rollback', paths: ['a.txt'],
    }))
    equal(stale?.code, 'git-rollback-stale', 'a clean path cannot be rolled back again')

    // 暂存新增会被移除，未跟踪目录会整目录清理，修改文件会恢复。
    const rest = await gitCommand({
      workspaceRoot: rollbackRepo, action: 'rollback', paths: ['b.txt', 'new.txt', 'newdir/'],
    })
    equal(rest.info.dirty, 0, 'rolling back the rest leaves a clean tree')
    check(!existsSync(join(rollbackRepo, 'new.txt')), 'rollback removes a staged-only addition')
    check(!existsSync(join(rollbackRepo, 'newdir')), 'rollback removes a selected untracked directory')
    equal(readFileSync(join(rollbackRepo, 'b.txt'), 'utf8'), 'two\n', 'rollback restores a modified tracked file')

    // 暂存的重命名必须把旧路径也还原，否则暂存区会留下一个删除。
    run(['mv', 'a.txt', 'moved.txt'])
    const renamed = await gitCommand({ workspaceRoot: rollbackRepo, action: 'info' })
    const movedEntry = renamed.files.find((file) => file.path === 'moved.txt')
    equal(movedEntry?.oldPath, 'a.txt', 'the info payload carries the old path of a rename')
    const renameRollback = await gitCommand({
      workspaceRoot: rollbackRepo, action: 'rollback', paths: ['moved.txt'],
    })
    check(existsSync(join(rollbackRepo, 'a.txt')), 'rolling back a staged rename restores the old path')
    check(!existsSync(join(rollbackRepo, 'moved.txt')), 'rolling back a staged rename removes the new path')
    equal(renameRollback.info.dirty, 0, 'the rename rollback leaves a clean tree')

    const none = await fails(gitCommand({ workspaceRoot: rollbackRepo, action: 'rollback', paths: [] }))
    equal(none?.code, 'git-no-paths', 'rollback requires at least one path')
    const outside = await fails(gitCommand({
      workspaceRoot: rollbackRepo, action: 'rollback', paths: ['../outside.txt'],
    }))
    equal(outside?.code, 'invalid-scope', 'rollback refuses a path outside the workspace')
    check(routeChangesWorkspace('/dsh-ide/git', { action: 'rollback' }) === true, 'rollback is a write action')
  } finally {
    rmSync(rollbackBase, { recursive: true, force: true })
  }
}

// ── 工作区是仓库子目录：状态路径、提交与 commit-detail 都要相对工作区 ──
{
  const subBase = mkdtempSync(join(tmpdir(), 'dsh-ide-git-subdir-'))
  const subRepo = join(subBase, 'repo')
  mkdirSync(subRepo)
  const gitSub = (args, cwd = subRepo) => {
    const result = spawnSync('git', args, { cwd, encoding: 'utf8' })
    if (result.status !== 0) throw new Error(`git ${args.join(' ')} failed: ${result.stderr.trim()}`)
    return result.stdout.trim()
  }
  try {
    gitSub(['init', '-q'])
    gitSub(['config', 'user.email', 'test@example.com'])
    gitSub(['config', 'user.name', 'Test'])
    mkdirSync(join(subRepo, 'web', 'api'), { recursive: true })
    writeFileSync(join(subRepo, 'web', 'api', 'a.java'), 'one\n')
    writeFileSync(join(subRepo, 'outside.txt'), 'outside\n')
    gitSub(['add', '.'])
    gitSub(['commit', '-qm', 'init'])
    writeFileSync(join(subRepo, 'web', 'api', 'a.java'), 'one\ntwo\n')
    writeFileSync(join(subRepo, 'outside.txt'), 'changed outside\n')

    const workspace = join(subRepo, 'web')
    const info = await gitCommand({ workspaceRoot: workspace, action: 'info' })
    equal(info.files.length, 1, 'a subdirectory workspace only lists files inside it')
    equal(info.files[0]?.path, 'api/a.java', 'a subdirectory status path is relative to the workspace')
    const committed = await gitCommand({ workspaceRoot: workspace, action: 'commit', message: 'fix: subdir', paths: ['api/a.java'] })
    equal(committed.files, 1, 'a subdirectory workspace can commit its own file')
    const detail = await gitCommand({ workspaceRoot: workspace, action: 'commit-detail', hash: committed.sha })
    equal(detail.files[0]?.path, 'api/a.java', 'a subdirectory commit detail is relative to the workspace')
  } finally {
    rmSync(subBase, { recursive: true, force: true })
  }
}

// ── 非当前分支的上游可以和本地分支不同名：推送仍要落到它的上游分支 ──
{
  const pushBase = mkdtempSync(join(tmpdir(), 'dsh-ide-git-upstream-'))
  const pushRepo = join(pushBase, 'repo')
  const pushRemote = join(pushBase, 'remote.git')
  mkdirSync(pushRepo)
  const gitPush = (args, cwd = pushRepo) => {
    const result = spawnSync('git', args, { cwd, encoding: 'utf8' })
    if (result.status !== 0) throw new Error(`git ${args.join(' ')} failed: ${result.stderr.trim()}`)
    return result.stdout.trim()
  }
  try {
    gitPush(['init', '-q'])
    gitPush(['config', 'user.email', 'test@example.com'])
    gitPush(['config', 'user.name', 'Test'])
    writeFileSync(join(pushRepo, 'a.txt'), 'one\n')
    gitPush(['add', '.'])
    gitPush(['commit', '-qm', 'init'])
    gitPush(['checkout', '-qb', 'topic'])
    writeFileSync(join(pushRepo, 'a.txt'), 'two\n')
    gitPush(['commit', '-qam', 'topic'])
    gitPush(['checkout', '-q', '-'])
    gitPush(['init', '--bare', '-q', pushRemote], pushBase)
    gitPush(['remote', 'add', 'origin', pushRemote])
    gitPush(['push', '-q', '-u', 'origin', 'topic:review/topic'])
    gitPush(['branch', '--set-upstream-to=origin/review/topic', 'topic'])
    gitPush(['checkout', '-q', 'topic'])
    writeFileSync(join(pushRepo, 'a.txt'), 'three\n')
    gitPush(['commit', '-qam', 'topic 2'])
    gitPush(['checkout', '-q', '-'])
    const pushed = await gitCommand({ workspaceRoot: pushRepo, action: 'push', branch: 'topic' })
    equal(pushed.branch, 'topic', 'pushing a named branch uses that branch')
    equal(gitPush(['ls-remote', '--heads', pushRemote, 'refs/heads/topic']), '', 'a renamed upstream does not create a same-named remote branch')
    equal(gitPush(['ls-remote', '--heads', pushRemote, 'refs/heads/review/topic']) !== '', true, 'the configured upstream branch receives the push')
  } finally {
    rmSync(pushBase, { recursive: true, force: true })
  }
}

console.log(failures === 0 ? '\nall git checks passed' : `\n${failures} git check(s) failed`)
process.exit(failures === 0 ? 0 : 1)
