import { test } from 'node:test'
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { mkdtemp, rm } from 'node:fs/promises'
import { join } from 'node:path'
import { tmpdir } from 'node:os'

test('讨论通知、独立核验申请与账号生命周期（隔离临时库）', async (t) => {
  const dir = await mkdtemp(join(tmpdir(), 'relay-features-'))
  const env = { ...process.env, DB_PATH: join(dir, 'feature.sqlite'), PORT: '0', RELAY_SHOW_CODES: '1', RELAY_MAIL_SINK: 'memory', RELAY_ANTI_ABUSE: 'off' }
  const service = spawn(process.execPath, ['server/index.mjs'], { env, stdio: ['ignore', 'pipe', 'inherit'] })
  const origin = String((await once(service.stdout, 'data'))[0]).trim()
  t.after(async () => {
    if (service.exitCode === null) { const exit = once(service, 'exit'); service.kill(); await exit }
    await rm(dir, { recursive: true, force: true, maxRetries: 4, retryDelay: 200 })
  })
  function client() {
    let cookie = ''
    return async (path, body, expected = 200) => {
      const res = await fetch(origin + '/api/' + path, {
        method: body ? 'POST' : 'GET',
        headers: { Origin: origin, 'X-Relay': '1', 'Content-Type': 'application/json', Cookie: cookie },
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(6000),
      })
      const json = await res.json()
      assert.equal(res.status, expected, path + ' ' + (json.error || ''))
      const set = res.headers.get('set-cookie')
      if (set) cookie = set.split(';')[0]
      return json
    }
  }
  const a = client(), b = client(), c = client()
  const cred = (name, password = 'testing-only-123') => ({ name, email: name + '@example.invalid', password })
  await a('register', cred('feat-a'))
  await b('register', cred('feat-b'))
  const seed = { title: '功能测试', summary: '摘要', description: '说明', category: '效率工具', license: 'MIT', draft: false,
    criteria: [{ input: '样例', expected: '结果', method: '运行', tolerance: '无', requiredEvidence: '记录' }] }
  const { id: ideaId } = await a('idea', seed)
  let seen = await a('state')
  assert.deepEqual(seen.comments, [])
  await b('comment', { ideaId, body: '这个场景支持离线吗？' })
  seen = await a('state')
  assert.equal(seen.comments.length, 1)
  assert.equal(seen.comments[0].own, false)
  assert.ok(seen.notifications.some((n) => n.body.includes('评论了你的创意') && !n.readAt))
  assert.equal((await b('state')).comments[0].own, true)
  const { id: claimId } = await b('claim', { ideaId })
  await b('claim-status', { id: claimId, status: 'building' })
  const work = { title: '实现', version: '1.0', description: '完成', usage: '运行', license: 'MIT',
    outcomes: [{ actual: '结果一致', evidence: '记录', status: 'passed' }] }
  const { id: subId } = await b('submit', { ...work, claimId })
  seen = await a('state')
  assert.deepEqual(seen.reviewRequests, [])
  assert.ok(seen.notifications.some((n) => n.body.includes('提交了') && n.link.includes('/' + subId)))
  await b('request-review', { submissionId: subId, note: '越权申请' }, 403)
  await a('request-review', { submissionId: subId, note: '请独立验证离线路径' })
  seen = await a('state')
  assert.deepEqual(seen.reviewRequests, [subId])
  await a('notifications-read', {})
  seen = await a('state')
  assert.equal(seen.notifications.every((n) => n.readAt), true)
  await c('register', cred('feat-c'))
  let cs = await c('state')
  assert.equal(cs.me.emailVerified, false)
  assert.equal(cs.me.sandbox, false)
  const sent = await c('code-verify', {})
  assert.match(sent.demoCode, /^\d{6}$/)
  await c('verify-email', { code: sent.demoCode === '000000' ? '111111' : '000000' }, 400)
  // A newer code supersedes the earlier one; only the latest can verify.
  const fresh = await c('code-verify', {})
  await c('verify-email', { code: fresh.demoCode })
  cs = await c('state')
  assert.equal(cs.me.emailVerified, true)
  const reset = await c('reset-request', { email: 'feat-c@example.invalid' })
  assert.match(reset.demoCode, /^\d{6}$/)
  await c('reset-password', { email: 'feat-c@example.invalid', code: reset.demoCode, password: 'reset-password-456' })
  const out = await c('state')
  assert.equal(out.me, null)
  const anon = client()
  await anon('login', { email: 'feat-c@example.invalid', password: 'testing-only-123' }, 401)
  await anon('login', { email: 'feat-c@example.invalid', password: 'reset-password-456' })
  await anon('change-password', { current: 'wrong-pass', password: 'changed-password-789' }, 400)
  await anon('change-password', { current: 'reset-password-456', password: 'changed-password-789' })
  const other = client()
  await other('login', { email: 'feat-c@example.invalid', password: 'reset-password-456' }, 401)
  await other('login', { email: 'feat-c@example.invalid', password: 'changed-password-789' })
  await anon('delete-account', { password: 'wrong-pass' }, 400)
  await anon('delete-account', { password: 'changed-password-789' })
  assert.equal((await anon('state')).me, null)
  assert.equal((await other('state')).me, null)
  await other('login', { email: 'feat-c@example.invalid', password: 'changed-password-789' }, 401)
})
