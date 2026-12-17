/**
 * 路由守卫：谁能进来、能读哪个工作区、只读会话能做什么。
 *
 * 这三件事决定了一个插件市场审查者最关心的边界——「无法验证宿主会话时拒绝
 * 访问，并按当前工作区权限读写」。这里不启动宿主，只喂假的 ctx 和假的会话，
 * 把判定逻辑钉死。
 */
import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { accessRefusal, assertWorkspacePath, insideRoot, sameWorkspaceRoot, scopeRefusal, sessionScopeOf, routeChangesWorkspace } from '../index.js'

const checks = []
const check = (ok, label, detail) => checks.push({ ok, label, detail })

/** 一个只有 get() 的假 ctx。 */
const fakeCtx = (services) => ({ get: (name) => services[name] })

/** 一条浏览器请求的形状，`requestRejection` 只看它是否被传给连接服务。 */
const fakeRequest = { headers: {} }

const session = { header: { cwd: '/work/app' } }

const scoped = (mode, root = '/work/app') => fakeCtx({
  connection: { requestRejection: () => undefined },
  sessions: { get: () => session },
  sandboxPolicy: { resolve: () => ({ mode, workspaceRoot: root }) },
})

/** 注册表：一个工作区装若干会话（面板显示的根来自它）。 */
const registryOf = (path, ids) => ({ list: () => ids.map((id) => ({ path, sessionIds: [id] })) })

// ── 工作区根的比较 ───────────────────────────────────────────────
check(sameWorkspaceRoot('/work/app', '/work/app') === true, '同一个根保持相等', '/work/app')
check(sameWorkspaceRoot('/work/app/', '/work/app') === true, '末尾斜杠不影响比较', '/work/app/')
check(sameWorkspaceRoot('/work/app', '/work/other') === false, '不同根不相等', '/work/other')
check(sameWorkspaceRoot('', '/work/app') === false, '空根不算相等', '')
check(sameWorkspaceRoot('work/app', '/work/app') === false, '相对路径不算相等', 'work/app')

// ── 路径是否在根内 ──────────────────────────────────────────────
check(insideRoot('/work/app', '/work/app/src/a.js') === true, '根内文件通过', '/work/app/src/a.js')
check(insideRoot('/work/app', '/work/app') === true, '根本身通过', '/work/app')
check(insideRoot('/work/app', '/work/application/a.js') === false, '前缀相同的兄弟目录不通过', '/work/application/a.js')
check(insideRoot('/work/app', '/etc/passwd') === false, '根外路径不通过', '/etc/passwd')
check(insideRoot('/work/app', '/work/app/../etc/passwd') === false, '用 .. 跳出根被折叠后拒绝', '..')
check(insideRoot('/work/app', '/work/app/./src/a.js') === true, '根内的 . 段被折叠后放行', './')

// ── 会话作用域 ──────────────────────────────────────────────────
const scope = await sessionScopeOf(scoped('workspace-write'), 'session-1')
check(scope?.roots?.[0] === '/work/app' && scope?.mode === 'workspace-write', '沙箱策略给出根与模式', JSON.stringify(scope && { roots: scope.roots, mode: scope.mode }))
check((await sessionScopeOf(scoped('read-only'), 'session-1'))?.mode === 'read-only', '只读会话读得出来', 'read-only')

const withoutPolicy = fakeCtx({ sessions: { get: () => session } })
const cwdScope = await sessionScopeOf(withoutPolicy, 'session-1')
check(cwdScope?.roots?.[0] === '/work/app' && cwdScope?.mode === 'read-only', '没有沙箱策略时退回会话 cwd 并当只读', JSON.stringify(cwdScope && { roots: cwdScope.roots, mode: cwdScope.mode }))

check(await sessionScopeOf(fakeCtx({ sessions: { get: () => undefined } }), 'session-1') === undefined, '不是活的会话就没有作用域', 'missing session')
check(await sessionScopeOf(scoped('workspace-write'), '') === undefined, '空会话 id 没有作用域', 'empty id')

// 真实踩到的两个场景：会话 cwd 在工作区子目录；切会话时宿主还没物化这个会话。
const subdirCtx = fakeCtx({
  connection: { requestRejection: () => undefined },
  sessions: { get: () => ({ header: { cwd: '/work/app/packages/api' } }) },
  sandboxPolicy: { resolve: () => ({ mode: 'workspace-write', workspaceRoot: '/work/app/packages/api' }) },
  workspaceRegistry: registryOf('/work/app', ['session-1']),
})
const subdirScope = await sessionScopeOf(subdirCtx, 'session-1')
check(subdirScope?.roots?.length === 2, '会话 cwd 与工作区根都算合法根', JSON.stringify(subdirScope?.roots))
check(await scopeRefusal(subdirCtx, { sessionId: 'session-1', workspaceRoot: '/work/app' }, '/dsh-ide/status') === undefined, '面板的工作区根被接受（不只认 cwd）', 'workspace root')
check(await scopeRefusal(subdirCtx, { sessionId: 'session-1', workspaceRoot: '/work/app/packages/api' }, '/dsh-ide/status') === undefined, '会话自己的 cwd 也被接受', 'cwd')

const coldCtx = fakeCtx({
  connection: { requestRejection: () => undefined },
  sessions: { get: () => undefined },
  workspaceRegistry: registryOf('/work/app', ['session-1']),
})
const coldScope = await sessionScopeOf(coldCtx, 'session-1')
check(coldScope?.roots?.[0] === '/work/app' && coldScope?.mode === 'read-only', '还没物化的会话靠工作区记录解析，且当只读', JSON.stringify(coldScope && { roots: coldScope.roots, mode: coldScope.mode }))
check(await scopeRefusal(coldCtx, { sessionId: 'session-1', workspaceRoot: '/work/app' }, '/dsh-ide/diff') === undefined, '切会话瞬间的读请求不再被拒', 'allowed')
check((await scopeRefusal(coldCtx, { sessionId: 'session-1', action: 'update' }, '/dsh-ide/lsp-update'))?.code === 'read-only-session', '权限投影也读不到时仍按只读兜底', 'read-only-session')
check((await scopeRefusal(coldCtx, { sessionId: 'session-2', workspaceRoot: '/work/app' }, '/dsh-ide/diff'))?.code === 'unknown-session', '不认识的会话仍被拒', 'unknown-session')
const noRoots = await sessionScopeOf(fakeCtx({ sessions: { get: () => ({ header: {} }) } }), 'session-1')
check(noRoots?.roots?.length === 0, '没有 cwd 也没有工作区记录时根为空（文件路由会因此拒绝）', JSON.stringify(noRoots?.roots))

// 还没物化的会话仍能从 DSH 的 permissions 投影读回真实模式——不能把
// 「宿主暂时没有这个 Session 对象」和「这个会话是只读权限」混为一谈。
let observations = 0
let disposedObservations = 0
const observationOf = (currentValue, cwd = '/work/app/packages/api') => ({
  header: { cwd },
  projections: { values: { permissions: { currentValue } } },
  [Symbol.dispose]: () => { disposedObservations += 1 },
})
const presetSpecs = {
  'danger-full-access': { sandbox: 'danger-full-access' },
  'workspace-write': { sandbox: 'workspace-write' },
  'read-only': { sandbox: 'read-only' },
}
const coldPermissionCtx = fakeCtx({
  connection: { requestRejection: () => undefined },
  sessions: { get: () => undefined },
  workspaceRegistry: registryOf('/work/app', ['session-1']),
  permissionPresets: { resolve: (name) => presetSpecs[name] },
  sessionQuery: { observeSession: async () => { observations += 1; return observationOf('danger-full-access') } },
})
const coldPermissionScope = await sessionScopeOf(coldPermissionCtx, 'session-1')
check(coldPermissionScope?.mode === 'danger-full-access', '未物化的会话从 permissions 投影读回真实权限', JSON.stringify(coldPermissionScope?.mode))
check(coldPermissionScope?.roots?.some((root) => root === '/work/app/packages/api') === true, '未物化会话的 cwd 也算合法根', JSON.stringify(coldPermissionScope?.roots))
check(await scopeRefusal(coldPermissionCtx, { sessionId: 'session-1', action: 'update' }, '/dsh-ide/lsp-update') === undefined, '冷读为完全权限的会话可以更新语言服务', 'allowed')
check(observations === 2 && disposedObservations === 2, '冷读的 observation 用完即释放', `${observations}/${disposedObservations}`)
check(await scopeRefusal(coldPermissionCtx, { sessionId: 'session-1' }, '/dsh-ide/text') === undefined, '冷会话的纯读路由照常放行', 'allowed')
check(observations === 2, '纯读路由不触发 permissions 冷读', String(observations))

const coldReadOnlyCtx = fakeCtx({
  connection: { requestRejection: () => undefined },
  sessions: { get: () => undefined },
  workspaceRegistry: registryOf('/work/app', ['session-1']),
  permissionPresets: { resolve: (name) => presetSpecs[name] },
  sessionQuery: { observeSession: async () => observationOf('read-only') },
})
check((await sessionScopeOf(coldReadOnlyCtx, 'session-1'))?.mode === 'read-only', '冷会话投影是只读时仍判只读', 'read-only')
check((await scopeRefusal(coldReadOnlyCtx, { sessionId: 'session-1', action: 'update' }, '/dsh-ide/lsp-update'))?.code === 'read-only-session', '冷读为只读的会话不能更新语言服务', 'read-only-session')

const coldCustomCtx = fakeCtx({
  connection: { requestRejection: () => undefined },
  sessions: { get: () => undefined },
  workspaceRegistry: registryOf('/work/app', ['session-1']),
  sessionQuery: {
    observeSession: async () => ({
      header: { cwd: '/work/app' },
      projections: { values: { permissions: { currentValue: 'custom' } } },
      data: { getState: () => ({ value: { sandbox: 'danger-full-access' } }) },
      [Symbol.dispose]: () => {},
    }),
  },
})
check((await sessionScopeOf(coldCustomCtx, 'session-1'))?.mode === 'danger-full-access', '自定义预设从原始权限投影读 sandbox 模式', 'danger-full-access')

// ── 鉴权（fail-closed） ────────────────────────────────────────
const anonymous = fakeCtx({})
const deniedAnonymous = accessRefusal(anonymous, fakeRequest)
check(deniedAnonymous?.status === 403 && deniedAnonymous?.code === 'unauthenticated', '没有连接服务时拒绝，而不是放行', String(deniedAnonymous?.code))

// DSH 0.3.0 删掉了 connection.requestRejection：认证改由 webServer.authorize()
// 在进入 handler 之前完成，能确认这一点时不应再自己拦一遍。
const serverAdmits = fakeCtx({ webServer: { authorize: () => ({ kind: 'allow' }) } })
check(accessRefusal(serverAdmits, fakeRequest) === undefined, '服务器自己做准入时放行（0.3.0 起）', 'allowed')
const serverWithoutAdmission = fakeCtx({ webServer: { register: () => () => {} } })
check(accessRefusal(serverWithoutAdmission, fakeRequest)?.code === 'unauthenticated',
  '服务器没有准入能力时仍然 fail-closed', String(accessRefusal(serverWithoutAdmission, fakeRequest)?.code))

const rejecting = fakeCtx({ connection: { requestRejection: () => 401 } })
const deniedRejected = accessRefusal(rejecting, fakeRequest)
check(deniedRejected?.status === 401 && deniedRejected?.code === 'unauthenticated', '连接服务拒绝时按 401 拒绝', String(deniedRejected?.status))

const accepting = fakeCtx({ connection: { requestRejection: () => undefined } })
check(accessRefusal(accepting, fakeRequest) === undefined, '有存活 Peer 的请求放行', 'allowed')

// ── 作用域与权限 ────────────────────────────────────────────────
check((await scopeRefusal(accepting, { sessionId: 'session-1' }, '/dsh-ide/text'))?.code === 'unknown-session', '没有会话的请求被拒', 'unknown-session')

const current = scoped('workspace-write')
check(await scopeRefusal(current, { sessionId: 'session-1', workspaceRoot: '/work/app' }, '/dsh-ide/text') === undefined, '会话自己的根放行', 'allowed')
check((await scopeRefusal(current, { sessionId: 'session-1', workspaceRoot: '/work/other' }, '/dsh-ide/text'))?.code === 'workspace-mismatch', '别的根一律拒绝', 'workspace-mismatch')
check(await scopeRefusal(current, { sessionId: 'session-1' }, '/dsh-ide/doctor') === undefined, '不需要工作区的路由可以不报根', 'allowed')

const readOnly = scoped('read-only')
check(await scopeRefusal(readOnly, { sessionId: 'session-1', workspaceRoot: '/work/app' }, '/dsh-ide/text') === undefined, '只读会话仍可读工作区', 'allowed')
check((await scopeRefusal(readOnly, { sessionId: 'session-1', action: 'update' }, '/dsh-ide/lsp-update'))?.code === 'read-only-session', '只读会话不能安装语言服务', 'read-only-session')
check(await scopeRefusal(readOnly, { sessionId: 'session-1', action: 'status' }, '/dsh-ide/lsp-update') === undefined, '只读会话仍可检查语言服务版本', 'allowed')
check(await scopeRefusal(current, { sessionId: 'session-1', action: 'update' }, '/dsh-ide/lsp-update') === undefined, '可写会话可以安装语言服务', 'allowed')
check(routeChangesWorkspace('/dsh-ide/lsp-update', { action: 'status' }) === false, '检查语言服务版本不是写操作', 'read')
check(routeChangesWorkspace('/dsh-ide/lsp-update', { action: 'update' }) === true, '更新语言服务是写操作', 'write')

// git 路由：读状态人人可读，写操作跟会话权限走。
check(await scopeRefusal(readOnly, { sessionId: 'session-1', workspaceRoot: '/work/app', action: 'info' }, '/dsh-ide/git') === undefined, '只读会话可以读 git 分支状态', 'allowed')
check(await scopeRefusal(readOnly, { sessionId: 'session-1', workspaceRoot: '/work/app', action: 'conflicts' }, '/dsh-ide/git') === undefined, '只读会话可以读冲突列表', 'allowed')
check(await scopeRefusal(readOnly, { sessionId: 'session-1', workspaceRoot: '/work/app', action: 'conflict' }, '/dsh-ide/git') === undefined, '只读会话可以读单个冲突文件', 'allowed')
check((await scopeRefusal(readOnly, { sessionId: 'session-1', workspaceRoot: '/work/app', action: 'resolve' }, '/dsh-ide/git'))?.code === 'read-only-session', '只读会话不能写回冲突结果', 'read-only-session')
check((await scopeRefusal(readOnly, { sessionId: 'session-1', workspaceRoot: '/work/app', action: 'complete-merge' }, '/dsh-ide/git'))?.code === 'read-only-session', '只读会话不能完成合并', 'read-only-session')
check((await scopeRefusal(readOnly, { sessionId: 'session-1', workspaceRoot: '/work/app', action: 'commit' }, '/dsh-ide/git'))?.code === 'read-only-session', '只读会话不能提交', 'read-only-session')
check((await scopeRefusal(readOnly, { sessionId: 'session-1', workspaceRoot: '/work/app', action: 'push' }, '/dsh-ide/git'))?.code === 'read-only-session', '只读会话不能推送', 'read-only-session')
check(await scopeRefusal(current, { sessionId: 'session-1', workspaceRoot: '/work/app', action: 'commit' }, '/dsh-ide/git') === undefined, '可写会话可以提交', 'allowed')
check((await scopeRefusal(current, { sessionId: 'session-1', workspaceRoot: '/work/other', action: 'info' }, '/dsh-ide/git'))?.code === 'workspace-mismatch', 'git 路由也核对工作区', 'workspace-mismatch')

// ── 真实路径：符号链接 / Windows 目录联接 ──────────────────────────
const base = mkdtempSync(join(tmpdir(), 'dsh-guard-'))
const workspace = join(base, 'ws')
const outside = join(base, 'outside')
mkdirSync(workspace)
mkdirSync(outside)
writeFileSync(join(workspace, 'ok.txt'), 'ok')
writeFileSync(join(outside, 'secret.txt'), 'secret')
let linked = true
try {
  symlinkSync(outside, join(workspace, 'escape'), process.platform === 'win32' ? 'junction' : 'dir')
  symlinkSync(workspace, join(base, 'ws-link'), process.platform === 'win32' ? 'junction' : 'dir')
} catch (error) {
  void error
  linked = false
}

if (linked) {
  check(insideRoot(workspace, join(workspace, 'ok.txt')) === true, '真实文件在工作区内', 'ok.txt')
  check(insideRoot(workspace, join(workspace, 'escape', 'secret.txt')) === false, '指向工作区外的链接不算根内', 'escape/secret.txt')
  let denied
  try {
    assertWorkspacePath(workspace, 'escape/secret.txt')
  } catch (error) {
    denied = error
  }
  check(denied?.status === 403 && denied?.code === 'path-outside-workspace', '写在工作区里的链接也拒绝读取', String(denied?.code))
  let plain = true
  try {
    assertWorkspacePath(workspace, 'ok.txt')
  } catch (error) {
    void error
    plain = false
  }
  check(plain === true, '普通相对路径放行', 'ok.txt')
  check(sameWorkspaceRoot(join(base, 'ws-link'), workspace) === true, '经链接进来也算同一个工作区', 'ws-link')
  check(insideRoot(workspace, join(workspace, 'not-created-yet.txt')) === true, '还不存在的文件按已存在祖先判定', 'new file')
}
rmSync(base, { recursive: true, force: true })

const failed = checks.filter((entry) => entry.ok !== true)
for (const entry of checks) if (entry.ok === true) console.log(`  ✓ ${entry.label}`)
for (const entry of failed) console.log(`  ✗ ${entry.label} — ${entry.detail}`)
console.log(failed.length === 0 ? 'all guard checks passed' : `${failed.length} guard check(s) failed`)
process.exitCode = failed.length === 0 ? 0 : 1
