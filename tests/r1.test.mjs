import test from 'node:test'
import assert from 'node:assert/strict'
import { spawn, execFileSync } from 'node:child_process'
import { once } from 'node:events'
import { mkdtemp, rm } from 'node:fs/promises'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { DatabaseSync } from 'node:sqlite'
import { deflateRawSync } from 'node:zlib'
import { publishViolation, claimViolation, claimExpired, dayStart, LIMITS } from '../server/policy.mjs'
import { inspectZip, inspectUpload } from '../server/artifacts.mjs'

const CRC = (() => {
  const t = []
  for (let n = 0; n < 256; n++) {
    let c = n
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1
    t[n] = c >>> 0
  }
  return (buf) => {
    let c = 0xffffffff
    for (const b of buf) c = t[(c ^ b) & 0xff] ^ (c >>> 8)
    return (c ^ 0xffffffff) >>> 0
  }
})()

function zip(files, { method = 8 } = {}) {
  const locals = []
  const centrals = []
  let offset = 0
  for (const [name, text] of Object.entries(files)) {
    const nameBuf = Buffer.from(name, 'utf8')
    const data = Buffer.from(text, 'utf8')
    const comp = method === 8 ? deflateRawSync(data) : data
    const crc = CRC(data)
    const local = Buffer.alloc(30)
    local.writeUInt32LE(0x04034b50, 0)
    local.writeUInt16LE(20, 4)
    local.writeUInt16LE(0x800, 6)
    local.writeUInt16LE(method, 8)
    local.writeUInt32LE(crc, 14)
    local.writeUInt32LE(comp.length, 18)
    local.writeUInt32LE(data.length, 22)
    local.writeUInt16LE(nameBuf.length, 26)
    locals.push(local, nameBuf, comp)
    const central = Buffer.alloc(46)
    central.writeUInt32LE(0x02014b50, 0)
    central.writeUInt16LE(20, 4)
    central.writeUInt16LE(20, 6)
    central.writeUInt16LE(0x800, 8)
    central.writeUInt16LE(method, 10)
    central.writeUInt32LE(crc, 16)
    central.writeUInt32LE(comp.length, 20)
    central.writeUInt32LE(data.length, 24)
    central.writeUInt16LE(nameBuf.length, 28)
    central.writeUInt32LE(offset, 42)
    centrals.push(central, nameBuf)
    offset += 30 + nameBuf.length + comp.length
  }
  const cd = Buffer.concat(centrals)
  const end = Buffer.alloc(22)
  end.writeUInt32LE(0x06054b50, 0)
  end.writeUInt16LE(Object.keys(files).length, 8)
  end.writeUInt16LE(Object.keys(files).length, 10)
  end.writeUInt32LE(cd.length, 12)
  end.writeUInt32LE(offset, 16)
  return Buffer.concat([...locals, cd, end])
}

const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAusB9Y9ZbQAAAABJRU5ErkJggg==', 'base64')

test('策略纯函数：发布限量冷却、认领并发秒抢、签到超时', () => {
  const now = Date.parse('2026-12-19T06:00:00.000Z')
  assert.equal(dayStart(now), '2026-12-18T16:00:00.000Z')
  assert.equal(publishViolation('new', { day: 2, week: 2, lastPublishedAt: null }, now).includes('今日发布'), true)
  assert.equal(publishViolation('trusted', { day: 2, week: 2, lastPublishedAt: null }, now), null)
  const cool = publishViolation('new', { day: 1, week: 1, lastPublishedAt: new Date(now - 3600000).toISOString() }, now)
  assert.match(cool, /冷却/)
  assert.match(publishViolation('frozen', { day: 0, week: 0, lastPublishedAt: null }, now), /冻结/)
  assert.equal(LIMITS.trusted.concurrentClaims, 3)
  assert.match(claimViolation('new', { active: 1, recent: 0 }, 999999, false).message, /同时进行中的认领最多 1/)
  assert.match(claimViolation('new', { active: 0, recent: 0 }, 1000, false).message, /秒抢/)
  assert.equal(claimViolation('new', { active: 0, recent: 0 }, 1000, true), null)
  assert.equal(claimViolation('new', { active: 0, recent: 0 }, 4000, false), null)
  assert.equal(claimViolation('new', { active: 0, recent: 3 }, 9000, false).code, 429)
  const base = { status: 'building', createdAt: new Date(now - 80 * 3600000).toISOString(), lastCheckinAt: new Date(now - 73 * 3600000).toISOString() }
  assert.equal(claimExpired(base, now), true)
  assert.equal(claimExpired({ ...base, lastCheckinAt: new Date(now - 3600000).toISOString() }, now), false)
  assert.equal(claimExpired({ ...base, status: 'pending' }, now), false)
  const etaPassed = { status: 'building', createdAt: new Date(now - 5 * 86400000).toISOString(), etaDays: 1, lastCheckinAt: new Date(now - 3600000).toISOString() }
  assert.equal(claimExpired(etaPassed, now), true)
})

test('附件白名单、内容嗅探、ZIP 目录与压缩炸弹防护', () => {
  const png = inspectUpload('原型截图.png', PNG)
  assert.equal(png.mime, 'image/png')
  assert.equal(png.sha256.length, 64)
  assert.throws(() => inspectUpload('fake.png', Buffer.from('MZ not a png')), /仅支持/)
  assert.throws(() => inspectUpload('page.html', Buffer.from('<script>alert(1)</script>')), /仅支持/)
  assert.throws(() => inspectUpload('vector.svg', Buffer.from('<svg></svg>')), /仅支持/)
  const good = zip({ 'src/app.js': 'console.log("ok")\n'.repeat(20), 'README.md': '# demo' }, { method: 0 })
  const info = inspectZip(good)
  assert.equal(info.entries, 2)
  assert.ok(info.files.some((f) => f.name === 'src/app.js'))
  const bad = zip({ '../evil.txt': 'x' })
  assert.throws(() => inspectZip(bad), /路径穿越/)
  const huge = zip({ 'bomb.txt': 'a'.repeat(300000) })
  assert.throws(() => inspectZip(huge), /压缩比异常/)
  assert.throws(() => inspectUpload('archive.zip', Buffer.from('<html>')), /仅支持/)
})

test('R1 隔离 HTTP：交付包、授权可见、认领承诺、逐项核验、四层限制与官方 Agent API', async (t) => {
  const dir = await mkdtemp(join(tmpdir(), 'relay-r1-'))
  const env = {
    ...process.env,
    DB_PATH: join(dir, 'r1.sqlite'),
    PORT: '0',
    UPLOAD_DIR: join(dir, 'uploads'),
    RELAY_ANTI_ABUSE: 'on',
    RELAY_RAPID_CLAIM_MS: '0',
    RELAY_CHECKIN_GRACE_HOURS: '72',
  }
  let service, origin
  async function start() {
    service = spawn(process.execPath, ['server/index.mjs'], { env, stdio: ['ignore', 'pipe', 'inherit'] })
    origin = String((await once(service.stdout, 'data'))[0]).trim()
  }
  t.after(async () => {
    if (service && service.exitCode === null) {
      const exit = once(service, 'exit')
      service.kill()
      await exit
    }
    await rm(dir, { recursive: true, force: true, maxRetries: 4, retryDelay: 200 })
  })
  await start()
  function client(name) {
    let cookie = ''
    const call = async (path, body, expected = 200, headers = {}) => {
      const res = await fetch(origin + '/api/' + path, {
        method: body ? 'POST' : 'GET',
        headers: { Origin: origin, 'X-Relay': '1', 'Content-Type': 'application/json', Cookie: cookie, 'User-Agent': 'Mozilla/5.0 RelayTest', ...headers },
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(8000),
      })
      const json = await res.json()
      assert.equal(res.status, expected, path + ' ' + (json.error || ''))
      const set = res.headers.get('set-cookie')
      if (set) cookie = set.split(';')[0]
      return json
    }
    const credentials = { name, email: name + '@example.invalid', password: 'testing-only-123' }
    return Object.assign(call, {
      register: () => call('register', credentials),
      login: () => call('login', credentials),
      state: () => call('state'),
      raw: async (path, { method = 'GET', headers = {}, body } = {}) => {
        const res = await fetch(origin + path, { method, headers: { Origin: origin, 'X-Relay': '1', Cookie: cookie, ...headers }, body, signal: AbortSignal.timeout(10000) })
        return res
      },
      upload: async (name, buf, { scope = 'idea', visibility = 'protected', expected = 200 } = {}) => {
        const res = await fetch(origin + '/api/upload', {
          method: 'POST',
          headers: {
            Origin: origin,
            'X-Relay': '1',
            Cookie: cookie,
            'Content-Type': 'application/octet-stream',
            'X-File-Name': encodeURIComponent(name),
            'X-Scope': scope,
            'X-Visibility': visibility,
            'User-Agent': 'Mozilla/5.0 RelayTest',
          },
          body: buf,
          signal: AbortSignal.timeout(10000),
        })
        const json = await res.json()
        assert.equal(res.status, expected, 'upload ' + name + ' ' + (json.error || ''))
        return json
      },
    })
  }
  const a = client('作者a'), b = client('实现者b'), c = client('观察者c'), d = client('智能体d'), ops = client('运营ops')
  const { id: aid } = await a.register()
  await b.register(); await c.register(); await d.register(); await ops.register()
  execFileSync(process.execPath, ['server/admin.mjs', 'grant', '运营ops@example.invalid'], { env })
  await ops.login()

  const criterion = { input: '导入演示原型并点击开始', expected: '计时开始并显示剩余时间', method: 'Edge 桌面实际操作核对', tolerance: '计时误差不超过 1 秒', requiredEvidence: '运行截图与说明' }
  const seed = {
    kind: 'help', title: '休息提醒桌面原型求助', summary: '已有桌面计时原型，需要补上跨屏提醒与稳定性验证', description: '已有可运行的桌面计时原型，可以切换工作与休息；现在需要实现者补上提醒稳定性和跨屏适配，并提交可复现的代码与截图。',
    progress: '已有桌面计时原型，可切换工作和休息', helpNeeded: '修复跨屏提醒并补充稳定性验证', link: 'https://example.invalid/prototype',
    criteria: [criterion], category: '效率工具', tags: ['桌面', '测试'], references: '', source: '', license: 'MIT',
    origin: 'original', aiDisclosure: '未使用 AI 生成内容', dependencies: '', sourceRepo: '', sourceCommit: '', draft: false,
  }

  // Upload and publish initial artifacts: public preview visible, protected source package hidden until author grants.
  await a.upload('bad.png', Buffer.from('not an image'), { expected: 400 })
  const oversized = Buffer.concat([PNG, Buffer.alloc(5 * 1024 * 1024)])
  await a.upload('huge.png', oversized, { expected: 413 })
  const preview = await a.upload('原型预览.png', PNG, { visibility: 'public' })
  assert.equal(preview.scope, 'idea'); assert.equal(preview.mime, 'image/png')
  const sourceZip = zip({ 'src/timer.js': 'export const seconds = 60\n'.repeat(200), 'README.md': '# prototype' })
  const protectedPack = await a.upload('源码草稿.zip', sourceZip, { visibility: 'protected' })
  assert.equal(protectedPack.details.entries, 2)
  const idea = await a('idea', { ...seed, artifactIds: [preview.id, protectedPack.id] })
  assert.equal(typeof idea.id, 'number')
  // Simulate time passing beyond the new-account publish cooldown (real fresh accounts hit 429 first).
  {
    const db = new DatabaseSync(env.DB_PATH)
    db.exec('PRAGMA busy_timeout=3000')
    db.prepare('UPDATE ideas SET createdAt=? WHERE id=?').run(new Date(Date.now() - 5 * 3600000).toISOString(), idea.id)
    db.close()
  }
  await a('idea', seed, 409) // duplicate title for same author
  const guest0 = await client('guest').state()
  assert.equal(guest0.artifacts.some((x) => x.id === preview.id), true)
  assert.equal(guest0.artifacts.some((x) => x.id === protectedPack.id), false)
  assert.equal((await a.state()).artifacts.some((x) => x.id === protectedPack.id), true)
  assert.equal((await client('guest').raw('/api/artifact/' + preview.id)).status, 200)
  assert.equal((await client('guest').raw('/api/artifact/' + protectedPack.id)).status, 404)
  assert.equal((await a.raw('/api/artifact/' + protectedPack.id)).status, 200)
  const rawDl = await a.raw('/api/artifact/' + protectedPack.id)
  assert.match(rawDl.headers.get('content-disposition') || '', /attachment/)
  assert.match(rawDl.headers.get('content-type') || '', /application\/zip/)

  // Claim commitment: plan/eta/test plan are mandatory; source secrets stay locked without explicit author grant.
  await b('claim', { ideaId: idea.id }, 400)
  await b('claim', { ideaId: idea.id, plan: '太短', etaDays: 3, testPlan: '按条件逐项测试并保存记录截图' }, 400)
  const claimB = await b('claim', { ideaId: idea.id, plan: '先复现原型并定位跨屏提醒问题，然后提交补丁与截图', etaDays: 3, testPlan: '按验收条件在 Edge 逐项复现并保存截图与日志', agentAssisted: true })
  assert.equal((await b.state()).claims.find((x) => x.id === claimB.id).viaAgent, true)
  assert.equal((await b.state()).artifacts.some((x) => x.id === protectedPack.id), false, '认领后不能自动看源码')
  assert.equal((await b.raw('/api/artifact/' + protectedPack.id)).status, 404)
  assert.equal((await b.raw('/api/artifact/' + preview.id)).status, 200)
  await b('grant-access', { claimId: claimB.id, value: true }, 403)
  await a('grant-access', { claimId: claimB.id, value: true })
  assert.equal((await b.state()).artifacts.some((x) => x.id === protectedPack.id), true)
  assert.equal((await b.raw('/api/artifact/' + protectedPack.id)).status, 200)
  assert.equal((await c.raw('/api/artifact/' + protectedPack.id)).status, 404)
  await a('grant-access', { claimId: claimB.id, value: false })
  assert.equal((await b.raw('/api/artifact/' + protectedPack.id)).status, 404)

  // Check-in log.
  await b('claim-checkin', { id: claimB.id, note: '短' }, 400)
  await b('claim-checkin', { id: claimB.id, note: '已复现问题并完成修复初稿，下一步补跨屏截图' })
  let bs = await b.state()
  assert.equal(bs.claims.find((x) => x.id === claimB.id).checkinCount, 1)
  assert.equal(bs.claimUpdates[0].note.includes('修复初稿'), true)
  await c('claim-checkin', { id: claimB.id, note: '尝试修改别人的认领记录' }, 403)
  await b('claim-status', { id: claimB.id, status: 'building' })

  // Deliverable package: protected submission redacted to outsiders, full to author and operator.
  const subFile = await b.upload('交付截图.png', PNG, { scope: 'submission', visibility: 'protected' })
  const work = {
    claimId: claimB.id, title: '休息提醒 v1 交付包', version: '1.0', description: '补齐跨屏提醒并通过本地验证', usage: '解压后按 README 启动', evidence: '', checklist: '',
    demo: '', repo: '', issues: '', source: '独立实现', license: 'MIT', parentId: null,
    outcomes: [{ actual: '计时正常并出现提醒', evidence: '见交付截图', status: 'passed' }],
    origin: 'original', aiDisclosure: '未用 AI 生成代码', dependencies: '无第三方依赖', sourceRepo: '', sourceCommit: '',
    artifactIds: [subFile.id],
  }
  const submitted = await b('submit', work)
  const authorState = await a.state()
  const fullWork = authorState.submissions.find((x) => x.id === submitted.id)
  assert.equal(fullWork.restricted, false); assert.equal(fullWork.description.includes('跨屏'), true)
  const outsider = await c.state()
  const hiddenWork = outsider.submissions.find((x) => x.id === submitted.id)
  assert.equal(hiddenWork.restricted, true); assert.equal('description' in hiddenWork, false); assert.equal('outcomes' in hiddenWork, false)
  assert.equal(outsider.reviews.some((r) => r.submissionId === submitted.id), false)
  assert.equal((await c.raw('/api/artifact/' + subFile.id)).status, 404)
  assert.equal((await a.raw('/api/artifact/' + subFile.id)).status, 200)
  assert.equal((await c.raw('/api/artifact/' + preview.id)).status, 200)

  // Structured review findings are mandatory and shown separately; author acceptance does not count VIB.
  await a('review', { submissionId: submitted.id, result: 'approved', evidence: '复现通过' }, 400)
  await a('review', { submissionId: submitted.id, result: 'approved', evidence: '复现通过', environment: 'Edge 1366 Windows', findings: [{ status: 'failed', actual: '提醒延迟', evidence: '日志' }] }, 400)
  await a('review', { submissionId: submitted.id, result: 'approved', evidence: '按条件逐项复现通过', environment: 'Edge 1366 / Windows 11', findings: [{ status: 'passed', actual: '计时与提醒均正常', evidence: '复测截图与记录' }] })
  const reviewed = await a.state()
  assert.equal(reviewed.reviews[0].capacity, 'author')
  assert.equal(reviewed.reviews[0].findings[0].status, 'passed')
  assert.equal(reviewed.reviews[0].environment.includes('Edge'), true)
  assert.equal(reviewed.metrics.vib, 0, '发起人验收不计独立核验')
  assert.equal((await b.state()).me.standing, 'trusted', '有通过验收的交付后升级为可信账号')
  assert.equal((await b.state()).agentTokens.length, 0)

  // Concurrency / trust limits: trusted B can publish more; new C's active claim blocks a second claim.
  const seed2 = { ...seed, title: '第二项测试需求：导出周报', summary: '需要把每周专注记录导出为可打印的周报文档' }
  const second = await a('idea', seed2)
  await a('idea', { ...seed, title: '第三项测试需求：被限额拦截' }, 429)
  const claimC = await c('claim', { ideaId: second.id, plan: '先阅读需求并列出实现步骤，再完成导出与截图', etaDays: 2, testPlan: '按验收条件逐项测试并保存输出文件与截图' })
  const ideaB = await b('idea', { ...seed, title: '可信账号B发布的测试需求', summary: '验证可信账号发布上限提升与认领并发限制' })
  await c('claim', { ideaId: ideaB.id, plan: '再认领一个项目，计划复现全部需求并提交对应截图', etaDays: 3, testPlan: '按验收条件逐项测试并记录复现环境与结果' }, 409)

  // Timeout release: stale check-in auto releases, records breach, revokes grants.
  const db = new DatabaseSync(env.DB_PATH)
  db.exec('PRAGMA busy_timeout=3000')
  const stale = new Date(Date.now() - 80 * 3600000).toISOString()
  db.prepare('UPDATE claims SET lastCheckinAt=? WHERE id=?').run(stale, claimC.id)
  db.close()
  const afterSweep = await client('guest').state()
  const expired = afterSweep.claims.find((x) => x.id === claimC.id)
  assert.equal(expired.status, 'cancelled'); assert.equal(expired.releaseReason, 'timeout')
  assert.equal((await c.state()).myBreachCount, 1)

  // Official Agent API: token, marked automation, scope and revoke checks.
  const tokD = await d('agent-token', { label: 'd-发布助手', scopes: ['publish', 'claim', 'checkin'] })
  assert.match(tokD.token, /^ir_agent_/)
  assert.equal('tokenHash' in tokD, false)
  assert.equal((await d.state()).agentTokens[0].label, 'd-发布助手')
  const agentPayload = { ...seed, title: '智能体D代为发布的测试需求', summary: '通过官方接口由智能体代为发布的需求' }
  const agentPost = async (path, token, body) => {
    const res = await fetch(origin + '/api/agent/' + path, { method: 'POST', headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json', 'User-Agent': 'agent-test/1.0' }, body: JSON.stringify(body), signal: AbortSignal.timeout(8000) })
    return { status: res.status, json: await res.json() }
  }
  const agIdea = await agentPost('idea', tokD.token, agentPayload)
  assert.equal(agIdea.status, 200, agIdea.json.error)
  assert.equal(agIdea.json.automated, true)
  const afterAgent = await client('guest').state()
  const agentIdea = afterAgent.ideas.find((x) => x.id === agIdea.json.id)
  assert.equal(agentIdea.automationSource, 'official_agent_api'); assert.equal(agentIdea.agentLabel, 'd-发布助手'); assert.equal(agentIdea.agentAssisted, true)
  assert.equal((await agentPost('idea', 'ir_agent_forged', agentPayload)).status, 401)
  const tokScope = await d('agent-token', { label: '只读进度助手', scopes: ['checkin'] })
  assert.equal((await agentPost('idea', tokScope.token, { ...agentPayload, title: '越权发布应被拒绝' })).status, 403)
  const tokC = await c('agent-token', { label: 'c-认领助手', scopes: ['claim', 'checkin'] })
  const agClaim = await agentPost('claim', tokC.token, { ideaId: ideaB.id, plan: '由官方智能体协助提交认领计划并跟进进度记录', etaDays: 4, testPlan: '按验收条件逐项验证并保存日志和截图证据' })
  assert.equal(agClaim.status, 200, agClaim.json.error)
  const cState = await c.state()
  const agentClaim = cState.claims.find((x) => x.id === agClaim.json.id)
  assert.equal(agentClaim.viaAgent, true); assert.equal(agentClaim.agentLabel, 'c-认领助手')
  const agCheck = await agentPost('claim-checkin', tokC.token, { id: agentClaim.id, note: '官方智能体更新：已完成资料阅读并开始复现验收项' })
  assert.equal(agCheck.status, 200, agCheck.json.error)
  assert.equal((await c.state()).claimUpdates.find((u) => u.claimId === agentClaim.id).viaAgent, true)
  await c('agent-token-revoke', { id: tokC.id })
  assert.equal((await agentPost('claim-checkin', tokC.token, { id: agentClaim.id, note: '撤销后不应再允许调用该智能体令牌' })).status, 401)

  // Operator console data and appeals.
  await b.state(); await c.state()
  const opsData = await ops('admin')
  assert.equal(opsData.artifacts.some((x) => x.id === protectedPack.id), true)
  assert.equal(opsData.artifacts.some((x) => 'storedName' in x), false)
  assert.equal(opsData.submissions.find((x) => x.id === submitted.id).artifactCount, 1)
  assert.equal(opsData.agentTokens.some((x) => x.label === 'd-发布助手' && !('tokenHash' in x)), true)
  await ops('admin', { action: 'setStanding', id: aid, standing: 'restricted' })
  await a.state()
  const appeal = await a('appeal', { reason: '我认为限制有误，请复核我今天的发布记录和冷却计算是否准确' })
  assert.equal((await a.state()).myAppeals[0].status, 'open')
  await ops('admin', { action: 'resolveAppeal', id: appeal.id, value: true, resolution: '复核通过，恢复新账号额度' })
  assert.equal((await a.state()).myAppeals[0].status, 'accepted')
  await ops('admin', { action: 'setStanding', id: aid, standing: 'frozen' })
  await a('idea', { ...seed, title: '冻结后的发布应被拦截' }, 403)
})
