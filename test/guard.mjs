/**
 * 路由守卫：谁能进来、能读哪个工作区、只读会话能做什么。
 *
 * 这三件事决定了一个插件市场审查者最关心的边界——「无法验证宿主会话时拒绝
 * 访问，并按当前工作区权限读写」。这里不启动宿主，只喂假的 ctx 和假的会话，
 * 把判定逻辑钉死。
 */
import { accessRefusal, insideRoot, sameWorkspaceRoot, scopeRefusal, sessionScopeOf } from '../index.js'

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
const scope = sessionScopeOf(scoped('workspace-write'), 'session-1')
check(scope?.root === '/work/app' && scope?.mode === 'workspace-write', '沙箱策略给出根与模式', JSON.stringify(scope && { root: scope.root, mode: scope.mode }))
check(sessionScopeOf(scoped('read-only'), 'session-1')?.mode === 'read-only', '只读会话读得出来', 'read-only')

const withoutPolicy = fakeCtx({ sessions: { get: () => session } })
const cwdScope = sessionScopeOf(withoutPolicy, 'session-1')
check(cwdScope?.root === '/work/app' && cwdScope?.mode === 'read-only', '没有沙箱策略时退回会话 cwd 并当只读', JSON.stringify(cwdScope && { root: cwdScope.root, mode: cwdScope.mode }))

check(sessionScopeOf(fakeCtx({ sessions: { get: () => undefined } }), 'session-1') === undefined, '不是活的会话就没有作用域', 'missing session')
check(sessionScopeOf(scoped('workspace-write'), '') === undefined, '空会话 id 没有作用域', 'empty id')
check(sessionScopeOf(fakeCtx({ sessions: { get: () => ({ header: {} }) } }), 'session-1') === undefined, '没有 cwd 的会话没有作用域', 'no cwd')

// ── 鉴权（fail-closed） ────────────────────────────────────────
const anonymous = fakeCtx({})
const deniedAnonymous = accessRefusal(anonymous, fakeRequest)
check(deniedAnonymous?.status === 403 && deniedAnonymous?.code === 'unauthenticated', '没有连接服务时拒绝，而不是放行', String(deniedAnonymous?.code))

const rejecting = fakeCtx({ connection: { requestRejection: () => 401 } })
const deniedRejected = accessRefusal(rejecting, fakeRequest)
check(deniedRejected?.status === 401 && deniedRejected?.code === 'unauthenticated', '连接服务拒绝时按 401 拒绝', String(deniedRejected?.status))

const accepting = fakeCtx({ connection: { requestRejection: () => undefined } })
check(accessRefusal(accepting, fakeRequest) === undefined, '有存活 Peer 的请求放行', 'allowed')

// ── 作用域与权限 ────────────────────────────────────────────────
check(scopeRefusal(accepting, { sessionId: 'session-1' }, '/dsh-ide/text')?.code === 'unknown-session', '没有会话的请求被拒', 'unknown-session')

const current = scoped('workspace-write')
check(scopeRefusal(current, { sessionId: 'session-1', workspaceRoot: '/work/app' }, '/dsh-ide/text') === undefined, '会话自己的根放行', 'allowed')
check(scopeRefusal(current, { sessionId: 'session-1', workspaceRoot: '/work/other' }, '/dsh-ide/text')?.code === 'workspace-mismatch', '别的根一律拒绝', 'workspace-mismatch')
check(scopeRefusal(current, { sessionId: 'session-1' }, '/dsh-ide/doctor') === undefined, '不需要工作区的路由可以不报根', 'allowed')

const readOnly = scoped('read-only')
check(scopeRefusal(readOnly, { sessionId: 'session-1', workspaceRoot: '/work/app' }, '/dsh-ide/text') === undefined, '只读会话仍可读工作区', 'allowed')
check(scopeRefusal(readOnly, { sessionId: 'session-1' }, '/dsh-ide/lsp-update')?.code === 'read-only-session', '只读会话不能安装语言服务', 'read-only-session')
check(scopeRefusal(current, { sessionId: 'session-1' }, '/dsh-ide/lsp-update') === undefined, '可写会话可以安装语言服务', 'allowed')

const failed = checks.filter((entry) => entry.ok !== true)
for (const entry of checks) if (entry.ok === true) console.log(`  ✓ ${entry.label}`)
for (const entry of failed) console.log(`  ✗ ${entry.label} — ${entry.detail}`)
console.log(failed.length === 0 ? 'all guard checks passed' : `${failed.length} guard check(s) failed`)
process.exitCode = failed.length === 0 ? 0 : 1
