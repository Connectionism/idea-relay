import { test } from 'node:test'
import assert from 'node:assert/strict'
import { spawn, execFileSync } from 'node:child_process'
import { once } from 'node:events'
import { mkdtemp, rm } from 'node:fs/promises'
import { join } from 'node:path'
import { tmpdir } from 'node:os'

test('隔离库 HTTP 全流程', async (t) => {
  const dir = await mkdtemp(join(tmpdir(), 'relay-test-'))
  const env = { ...process.env, DB_PATH: join(dir, 'test.sqlite'), PORT: '0', RELAY_ANTI_ABUSE: 'off' }
  let service, origin
  async function start() {
    service = spawn(process.execPath, ['server/index.mjs'], { env, stdio: ['ignore', 'pipe', 'inherit'] })
    origin = String((await once(service.stdout, 'data'))[0]).trim()
  }
  async function stop() {
    if (service.exitCode === null && service.signalCode === null) {
      const exit = once(service, 'exit')
      service.kill()
      await exit
    }
  }
  t.after(async () => {
    await stop()
    await rm(dir, { recursive: true, force: true, maxRetries: 4, retryDelay: 200 })
  })
  await start()
  function client(name) {
    let cookie = ''
    const call = async (path, body, expected = 200, source = origin) => {
      const res = await fetch(origin + '/api/' + path, {
        method: body ? 'POST' : 'GET',
        headers: { Origin: source, 'X-Relay': '1', 'Content-Type': 'application/json', Cookie: cookie },
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(6000),
      })
      const json = await res.json()
      assert.equal(res.status, expected, path + ' ' + (json.error || ''))
      const set = res.headers.get('set-cookie')
      if (set) {
        assert.match(set, /HttpOnly; SameSite=Strict/)
        cookie = set.split(';')[0]
      }
      return json
    }
    const credentials = { name, email: name + '@example.invalid', password: 'testing-only-123' }
    return Object.assign(call, {
      register: () => call('register', credentials),
      login: () => call('login', credentials),
      state: () => call('state'),
    })
  }
  const a = client('a'),
    b = client('b'),
    c = client('c'),
    admin = client('admin'),
    guest = client('guest')
  const { id: aid } = await a.register(),
    { id: bid } = await b.register()
  const { id: cid } = await c.register()
  await admin.register()
  const seed = {
    title: '测试创意',
    category: '效率工具',
    summary: '概要',
    description: '说明',
    criteria: [
      {
        input: '输入初始样例',
        expected: '得到初始结果',
        method: '按步骤运行并对照输出',
        tolerance: '不允许误差',
        requiredEvidence: '运行记录与截图',
      },
    ],
    license: 'MIT',
    draft: false,
  }
  const work = {
    title: '成果',
    version: 'v1',
    description: '完成',
    usage: '复现',
    checklist: '逐条验证',
    evidence: '文本证据',
    outcomes: [{ actual: '逐条验证完成', evidence: '文本证据', status: 'passed' }],
    license: 'MIT',
  }
  function desk(change, success = true) {
    const code =
      "import {applyDecision} from './server/desk.mjs';try{applyDecision(JSON.parse(process.argv[1]));console.log('ok')}catch(e){if(!e.status)throw e;console.log('denied')}"
    const out = execFileSync(
      process.execPath,
      ['--input-type=module', '-e', code, JSON.stringify({ reason: '隔离回归', ...change })],
      { env, encoding: 'utf8' },
    )
    assert.equal(out.trim(), success ? 'ok' : 'denied')
  }
  const draft = await a('idea', { title: '私有草稿', draft: true, kind: 'help' })
  const ideaId = draft.id
  const claim = (who) => who('claim', { ideaId })
  const build = (who, id) => who('claim-status', { id, status: 'building' })
  const approve = (who, submissionId, status = 200) =>
    who('review', { submissionId, result: 'approved', evidence: '实际复现步骤与记录' }, status)
  const mod = (action, id, value = true) => admin('admin', { action, id, value })
  await t.test('会话、同源校验、草稿和账号隔离', async () => {
    assert.equal((await b.state()).ideas.length, 0)
    const anon = await guest.state()
    assert.equal(anon.me, null)
    assert.equal(
      anon.users.some((u) => 'email' in u || 'hash' in u),
      false,
    )
    await guest('idea', seed, 401)
    await a('idea', seed, 403, 'http://localhost:9000')
    await b('idea', { ...seed, id: ideaId, version: 1 }, 403)
    await b('admin', undefined, 403)
    await b('admin', { action: 'feature', id: ideaId, value: true }, 403)
    await a('idea', { ...seed, link: 'file:///invalid' }, 400)
    await a('idea', { ...seed, criteria: '随便写的标准' }, 400)
    await a('idea', { ...seed, license: '随便用' }, 400)
    await a('idea', { ...seed, criteria: [{ ...seed.criteria[0], method: '' }] }, 400)
    await a('idea', { ...seed, progress: '超'.repeat(101) }, 400)
    await a('idea', { ...seed, id: ideaId, version: 1, progress: '网页原型', helpNeeded: '导出' }, 400)
    await a('idea', {
      ...seed,
      id: ideaId,
      version: 1,
      progress: '网页原型',
      helpNeeded: '导出',
      link: 'https://example.invalid/prototype',
    })
    await b('favorite', { ideaId })
    assert.deepEqual((await b.state()).favorites, [ideaId])
    assert.deepEqual((await a.state()).favorites, [])
  })
  const { id: claimId } = await claim(b),
    { id: another } = await claim(c)
  await t.test('多人认领、取消、状态与验收版本锁定', async () => {
    await b('claim', { ideaId }, 409)
    await a('claim-status', { id: claimId, status: 'building' }, 403)
    await b('submit', { ...work, claimId }, 409)
    await c('claim-status', { id: another, status: 'cancelled' })
    await a('idea', { ...seed, id: ideaId, version: 2, criteria: [{ ...seed.criteria[0], expected: '新标准' }] })
    await a('idea', { ...seed, id: ideaId, version: 2 }, 409)
    const s = await b.state()
    assert.equal(s.ideas.find(i => i.id === ideaId).kind, 'help')
    assert.equal(s.ideas.find(i => i.id === ideaId).helpNeeded, '导出')
    assert.equal(s.versions.find(i => i.id === ideaId && i.version === 2).progress, '网页原型')
    assert.equal(s.claims.find((v) => v.id === claimId).version, 2)
    assert.deepEqual(s.versions.find((v) => v.version === 2).criteria, seed.criteria)
    await build(b, claimId)
  })
  let accepted
  await t.test('待验收和退修不计入 VIB，禁止自审和重复审核', async () => {
    await b('submit', { ...work, claimId, outcomes: [] }, 400)
    await b('submit', { ...work, claimId, outcomes: [{ ...work.outcomes[0], evidence: '' }] }, 400)
    const { id } = await b('submit', { ...work, claimId })
    assert.equal((await b.state()).metrics.vib, 0)
    await approve(b, id, 403)
    await approve(c, id, 403)
    await c('idea', { ...seed, parentId: ideaId, parentSubmissionId: id }, 400)
    await a('review', { submissionId: id, result: 'changes', evidence: '需补充截图' })
    assert.equal((await b.state()).metrics.vib, 0)
    accepted = (await b('submit', { ...work, claimId, version: 'v2' })).id
    desk({ action: 'assign', target: accepted, reviewerId: cid })
    await approve(c, accepted)
    await approve(a, accepted, 409)
    assert.equal((await b.state()).metrics.vib, 1)
  })
  await t.test('衍生与作者自做、管理员授权、贡献署名', async () => {
    await c('idea', { ...seed, parentId: ideaId, parentSubmissionId: accepted })
    const { id } = await claim(a)
    await build(a, id)
    const self = await a('submit', { ...work, claimId: id, parentId: accepted })
    await approve(a, self.id, 403)
    const pendingStats = JSON.parse(
      execFileSync(process.execPath, ['server/report.mjs', env.DB_PATH, '--json'], { encoding: 'utf8' }),
    )
    assert.equal(pendingStats.其中作者自做, 1)
    execFileSync(process.execPath, ['server/admin.mjs', 'grant', 'admin@example.invalid'], { env })
    assert.equal((await admin.state()).me, null)
    await admin.login()
    await approve(admin, self.id)
    const s = await guest.state()
    assert.deepEqual(s.metrics, { users: 4, ideas: 2, submissions: 3, self: 1, independent: 2, vib: 1, weeklyVib: 1, verifiedSeeds: 1 })
    assert.equal(s.ideas[0].parentSubmissionId, accepted)
    assert.ok(s.contributions.some((v) => v.userId === cid && v.submissionId === accepted))
    assert.ok(s.contributions.some((v) => v.userId === bid && v.submissionId === accepted))
  })
  await t.test('举报、隐藏与恢复、精选、停用和审计', async () => {
    const r = await c('report', { kind: 'submission', targetId: accepted, reason: '示例举报' })
    await mod('closeReport', r.id)
    await mod('hideSubmission', accepted)
    assert.equal((await guest.state()).metrics.vib, 0)
    await mod('hideSubmission', accepted, false)
    await mod('hideIdea', ideaId)
    assert.equal((await guest.state()).submissions.length, 0)
    await mod('hideIdea', ideaId, false)
    await mod('feature', ideaId)
    assert.equal((await guest.state()).ideas.find((i) => i.id === ideaId).featured, true)
    await mod('disableUser', bid)
    assert.equal((await b.state()).me, null)
    await mod('disableUser', bid, false)
    const data = await admin('admin')
    assert.equal(data.reports[0].closed, true)
    assert.ok(data.logs.some((l) => l.action.includes('隐藏成果')))
  })
  await t.test('本地只读汇总与可见指标一致，不输出用户内容', async () => {
    const snapshot = await guest.state()
    const raw = execFileSync(process.execPath, ['server/report.mjs', env.DB_PATH, '--json'], {
      encoding: 'utf8',
    })
    const counts = JSON.parse(raw)
    assert.equal(counts.公开创意数, snapshot.metrics.ideas)
    assert.equal(counts.按账号去重的VIB, snapshot.metrics.vib)
    assert.equal(counts.本周VIB, snapshot.metrics.weeklyVib)
    assert.equal(counts.核验覆盖创意数, 1)
    assert.equal(counts.未结举报, 0)
    assert.equal(counts.验收通过率, '66.7% (2/3)')
    assert.equal(counts.成果复用率, '50.0% (1/2)')
    assert.doesNotMatch(raw, /example.invalid|测试创意|文本证据/)
  })
  await t.test('团队与测试标记只影响可计入的 VIB，举报处置可逆并留审计', async () => {
    const flag = (kind) => desk({ action: 'flag', target: bid, kind })
    for (const kind of ['test', 'team']) {
      flag(kind)
      const view = await guest.state()
      assert.equal(view.metrics.weeklyVib, 0)
      assert.equal(view.metrics.verifiedSeeds, 0)
      assert.equal(view.submissions.find(w => w.id === accepted).teamWork, kind === 'team')
      assert.equal((await guest.state()).metrics.vib, 0)
      assert.equal((await guest.state()).metrics.independent, 2)
    }
    flag(null)
    const { id: target } = await c('report', { kind: 'submission', targetId: accepted, reason: '内容核对' })
    const report = (mode) => desk({ action: 'report', target, mode })
    report('hide')
    assert.equal((await guest.state()).metrics.vib, 0)
    assert.equal((await admin('admin')).reports[0].closed, true)
    report('restore')
    report('reopen')
    assert.equal((await admin('admin')).reports[0].closed, false)
    report('close')
    assert.equal((await guest.state()).metrics.vib, 1)
    assert.ok((await admin('admin')).logs.some((l) => l.action.includes('本机运营 举报')))
  })
  await t.test('重启持久性、登出与恢复认领', async () => {
    await stop()
    await start()
    await b.login()
    const s = await b.state()
    assert.equal(s.metrics.vib, 1)
    assert.equal(s.me.id, bid)
    // New protected submissions hide evidence from unrelated guests; the idea author still reads all.
    assert.equal(s.reviews.length, 2)
    const authorView = await a.state()
    assert.equal(authorView.reviews.length, 3)
    assert.equal((await guest.state()).submissions.every((w) => w.restricted !== false || !('evidence' in w)), true)
    await b('logout', {})
    assert.equal((await b.state()).me, null)
    const again = await claim(c)
    assert.notEqual(again.id, another)
  })
  await t.test('指派只允许核验单次提交、不能自审或管理，撤回即时生效，重交不继承', async () => {
    await b.login()
    const { id: other } = await a('idea', seed)
    const { id: claimId } = await a('claim', { ideaId: other })
    await build(a, claimId)
    const { id: target } = await a('submit', { ...work, claimId })
    const assign = (reviewerId, success = true) => desk({ action: 'assign', target, reviewerId }, success)
    assign(aid, false)
    const { id: competing } = await b('claim', { ideaId: other })
    assign(bid, false)
    assign(cid)
    assert.equal((await c.state()).submissions[0].assignedToMe, true)
    assert.equal((await guest.state()).submissions[0].assignedToMe, false)
    await c('admin', undefined, 403)
    await c('admin', { action: 'hideIdea', id: other, value: true }, 403)
    assign(null)
    await approve(c, target, 403)
    assign(cid)
    const { id: joined } = await c('claim', { ideaId: other })
    await approve(c, target, 403)
    await c('claim-status', { id: joined, status: 'cancelled' })
    await approve(c, target, 403)
    assign(cid)
    desk({ action: 'flag', target: cid, kind: 'team' })
    await approve(c, target, 403)
    assert.equal((await guest.state()).metrics.weeklyVib, 0)
    assign(cid, false)
    desk({ action: 'flag', target: cid, kind: null })
    assign(cid)
    await c('review', { submissionId: target, result: 'changes', evidence: '补充记录' })
    const revision = await a('submit', { ...work, claimId, version: 'v2' })
    await approve(c, revision.id, 403)
    desk({ action: 'assign', target: revision.id, reviewerId: cid })
    await approve(c, revision.id)
    const s = await guest.state()
    assert.equal((await c.state()).reviews[0].capacity, 'assigned')
    assert.equal(s.metrics.vib, 1)
    assert.equal(s.submissions[0].assignedToMe, false)
    assert.ok(competing)
    await build(b, competing)
    const byOther = await b('submit', { ...work, claimId: competing })
    await approve(a, byOther.id)
    const after = await guest.state()
    assert.equal((await a.state()).reviews[0].capacity, 'author')
    assert.equal(after.metrics.verifiedSeeds, 1)
    assert.equal(after.metrics.weeklyVib, 1)
    assert.equal(after.metrics.vib, 1)
    const { id: conflictIdea } = await c('idea', seed)
    const { id: conflictClaim } = await b('claim', { ideaId: conflictIdea })
    await build(b, conflictClaim)
    const conflictWork = await b('submit', { ...work, claimId: conflictClaim })
    await admin('claim', { ideaId: conflictIdea })
    await approve(admin, conflictWork.id, 403)
    assert.equal((await guest.state()).metrics.vib, 1)
  })
})
