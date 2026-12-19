import { categories } from '../src/types.ts'
import { OUTCOME_LABELS } from '../src/contract.ts'
import { ideaContract, readAcceptance, workContract } from './contract.mjs'
import { run, get, log, now } from './db.mjs'
import { id, bool, str, check, allowed, link } from './validate.mjs'
import { throttle } from './auth.mjs'
import { createHash, randomBytes } from 'node:crypto'
import { bindArtifacts } from './artifacts.mjs'
import {
  ANTI_ABUSE_ON,
  sweepExpiredClaims,
  assertPublishAllowed,
  assertClaimAllowed,
  recordRisk,
  observeClient,
  promoteStanding,
} from './policy.mjs'

function find(row) {
  check(row, '内容不存在或已隐藏', 404)
  return row
}
function notify(userId, body, link) {
  run('INSERT INTO notifications(userId,body,link,createdAt) VALUES(?,?,?,?)', userId, body, link, now())
}
const live = (ideaId) => find(get('SELECT * FROM ideas WHERE id=? AND draft=0 AND hidden=0', id(ideaId)))
const work = (workId) => find(get('SELECT * FROM works WHERE id=? AND hidden=0', id(workId)))
function contribution(userId, ideaId, version, action, submissionId = null) {
  run(
    'INSERT INTO contributions(userId,ideaId,version,submissionId,action,createdAt) VALUES(?,?,?,?,?,?)',
    userId,
    ideaId,
    version,
    submissionId,
    action,
    now(),
  )
  log(userId, action + ' #' + ideaId + ' v' + version + (submissionId ? ' 成果 #' + submissionId : ''))
}

const ORIGINS = ['original', 'derived', 'rewrite']
function agentMeta(b, ctx = {}) {
  const viaAgent = !!ctx.viaAgent
  const assisted = viaAgent || b.agentAssisted === true
  return {
    agentAssisted: assisted,
    automationSource: viaAgent ? 'official_agent_api' : assisted ? 'self_declared' : 'none',
    agentLabel: viaAgent ? String(ctx.agentLabel || '').slice(0, 60) : assisted ? '用户自述' : '',
  }
}

function sourceFields(b, required) {
  const origin = str(b.origin, 20, false)
  check(!origin || ORIGINS.includes(origin), '来源类型不正确')
  const sourceRepo = link(b.sourceRepo)
  const sourceCommit = str(b.sourceCommit, 100, false)
  const dependencies = str(b.dependencies, 2000, false)
  const aiDisclosure = str(b.aiDisclosure, 1000, false)
  if (required && ANTI_ABUSE_ON) {
    check(origin, '请选择来源类型：原创、改编或重写')
    check(aiDisclosure.length >= 2, '请说明 AI 辅助范围，未使用 AI 也请写明')
    if (origin !== 'original') {
      check(sourceRepo, '改编或重写须填写上游仓库或来源链接')
      check(sourceCommit, '改编或重写须填写对应的上游提交号或版本')
    }
  }
  return { origin, sourceRepo, sourceCommit, dependencies, aiDisclosure }
}

function save(userId, b, ctx = {}) {
  const draft = bool(b.draft)
  const prior = b.id == null ? null : find(get('SELECT * FROM ideas WHERE id=? AND hidden=0', id(b.id)))
  const parentId = b.parentId ?? null
  const parentSubmissionId = b.parentSubmissionId ?? null
  if (prior) {
    allowed(prior.authorId === userId)
    check(prior.version === b.version, '版本已变更，请刷新后重试', 409)
    check(prior.draft || !draft, '已发布的创意无法转为草稿')
    check(parentId === prior.parentId && parentSubmissionId === prior.parentSubmissionId, '不可更改来源关系')
  } else {
    if (parentId !== null) live(parentId)
    if (parentSubmissionId !== null) {
      const source = work(parentSubmissionId)
      check(source.ideaId === parentId && source.status === 'approved', '来源成果须属于原创意且已通过验收')
    }
  }
  const tags = b.tags ?? []
  check(Array.isArray(tags) && tags.length <= 10, '最多可添加 10 个标签')
  const category = str(b.category, 60, !draft)
  check(!category || categories.includes(category), '分类不正确')
  const previous = prior ? JSON.parse(prior.payload) : {}
  const progress = str(b.progress ?? previous.progress, 100, false)
  const helpNeeded = str(b.helpNeeded ?? previous.helpNeeded, 160, false)
  const materialLink = link(b.link ?? previous.link)
  // Legacy clients may omit kind: only treat it as help when a usable material link exists too.
  const inferredKind = helpNeeded && materialLink ? 'help' : 'idea'
  const kind = b.kind ?? previous.kind ?? inferredKind
  check(['idea', 'help'].includes(kind), '发布类型不正确')
  check(
    draft || kind !== 'help' || (progress && helpNeeded && materialLink),
    '半成品求助发布前需填写当前进度、需要帮助和 HTTP(S) 材料链接',
  )
  const contract = ideaContract(
    { ...b, criteria: b.criteria ?? previous.criteria, license: b.license ?? previous.license },
    draft,
  )
  const title = str(b.title, 100)
  const summary = str(b.summary, 300, !draft)
  const description = str(b.description, 10000, !draft)
  const isNewPublish = !draft && (!prior || prior.draft)
  if (isNewPublish) {
    assertPublishAllowed(userId)
    if (ANTI_ABUSE_ON) {
      check(title.length >= 4, '标题至少需要 4 个字')
      check(summary.length >= 8, '一句话介绍至少需要 8 个字，请写清为谁解决什么')
      check(description.length >= 20, '创意描述至少需要 20 个字，请写清场景、现状与期望')
      const duplicate = get(
        `SELECT id FROM ideas WHERE authorId=? AND draft=0 AND id<>?
         AND lower(trim(json_extract(payload,'$.title')))=lower(trim(?))`,
        userId,
        prior?.id || 0,
        title,
      )
      check(!duplicate, '已发布过相同标题的需求，请更新原创意，不要重复发布', 409)
    }
  }
  const source = sourceFields(b, !draft)
  const meta = agentMeta(b, ctx)
  const payload = JSON.stringify({
    kind,
    title,
    summary,
    description,
    criteria: contract.criteria,
    category,
    license: contract.license,
    progress,
    helpNeeded,
    problem: str(b.problem, 3000, false),
    audience: str(b.audience, 3000, false),
    outcome: str(b.outcome, 3000, false),
    references: str(b.references, 3000, false),
    source: str(b.source, 3000, false),
    link: materialLink,
    tags: [...new Set(tags.map((tag) => str(tag, 30)))],
    ...source,
    ...meta,
  })
  const time = now()
  const version = (prior?.version || 0) + 1
  let ideaId
  if (prior) {
    ideaId = prior.id
    run(
      'UPDATE ideas SET draft=?,payload=?,version=?,updatedAt=?,createdAt=? WHERE id=?',
      draft,
      payload,
      version,
      time,
      prior.draft && !draft ? time : prior.createdAt,
      ideaId,
    )
  } else {
    ideaId = run(
      `INSERT INTO ideas(authorId,draft,payload,version,createdAt,updatedAt,parentId,parentSubmissionId)
      VALUES(?,?,?,?,?,?,?,?)`,
      userId,
      draft,
      payload,
      version,
      time,
      time,
      parentId,
      parentSubmissionId,
    )
  }
  if (!draft) {
    run(
      'INSERT INTO versions(ideaId,version,updatedAt,payload) VALUES(?,?,?,?)',
      ideaId,
      version,
      time,
      payload,
    )
    contribution(
      userId,
      ideaId,
      version,
      prior && !prior.draft ? '升级创意' : parentId ? '衍生创意' : '发起创意',
    )
    if (b.artifactIds !== undefined) {
      bindArtifacts(userId, { scope: 'idea', ideaId, version, submissionId: null }, b.artifactIds)
    }
  } else log(userId, '保存草稿 #' + ideaId)
  return { id: ideaId }
}

function claim(userId, b, ctx = {}) {
  const idea = live(b.ideaId)
  check(
    !get("SELECT 1 FROM claims WHERE ideaId=? AND userId=? AND status!='cancelled'", idea.id, userId),
    '你已认领此创意',
    409,
  )
  let plan = ''
  let testPlan = ''
  let etaDays = null
  if (ANTI_ABUSE_ON) {
    plan = str(b.plan, 1000)
    check(plan.length >= 10, '请填写至少 10 个字的实现计划：准备怎么做、先交付什么')
    testPlan = str(b.testPlan, 1000)
    check(testPlan.length >= 10, '请填写至少 10 个字的自测与验收方式')
    etaDays = Number(b.etaDays)
    check(Number.isInteger(etaDays) && etaDays >= 1 && etaDays <= 30, '预计周期须为 1 至 30 天的整数')
    assertClaimAllowed(userId, idea)
  } else {
    plan = str(b.plan ?? '', 1000, false)
    testPlan = str(b.testPlan ?? '', 1000, false)
    if (b.etaDays !== undefined && b.etaDays !== null && b.etaDays !== '') etaDays = Number(b.etaDays) || null
  }
  const meta = agentMeta(b, ctx)
  const time = now()
  const claimId = run(
    `INSERT INTO claims(ideaId,userId,version,status,createdAt,plan,etaDays,testPlan,lastCheckinAt,checkinCount,viaAgent,agentLabel)
     VALUES(?,?,?,'claimed',?,?,?,?,?,0,?,?)`,
    idea.id,
    userId,
    idea.version,
    time,
    plan,
    etaDays,
    testPlan,
    time,
    meta.agentAssisted ? 1 : 0,
    meta.agentLabel,
  )
  // Joining the implementation ends any outstanding independent assignment for this idea.
  run(
    'DELETE FROM reviewer_assignments WHERE reviewerId=? AND submissionId IN (SELECT id FROM works WHERE ideaId=?)',
    userId,
    idea.id,
  )
  contribution(userId, idea.id, idea.version, '认领创意')
  if (idea.authorId !== userId) notify(idea.authorId, userName(userId) + ' 认领了你的创意「' + ideaTitle(idea) + '」', '#/idea/' + idea.id)
  return { id: claimId }
}
function userName(userId) {
  return get('SELECT name FROM users WHERE id=?', userId)?.name || '用户'
}
const ideaTitle = (row) => JSON.parse(row.payload).title || '未命名创意'
function myClaim(userId, claimId) {
  const c = find(get('SELECT * FROM claims WHERE id=?', id(claimId)))
  allowed(c.userId === userId)
  live(c.ideaId)
  return c
}
function changeStatus(userId, b) {
  const c = myClaim(userId, b.id)
  const start = b.status === 'building' && c.status === 'claimed'
  const cancel = b.status === 'cancelled' && ['claimed', 'building', 'changes'].includes(c.status)
  check(start || cancel, '当前阶段不能进行该操作', 409)
  if (cancel) {
    run("UPDATE claims SET status='cancelled',releaseReason='user' WHERE id=?", c.id)
    run('UPDATE idea_access_grants SET revokedAt=? WHERE ideaId=? AND userId=? AND revokedAt IS NULL', now(), c.ideaId, userId)
    if (ANTI_ABUSE_ON) {
      const recentCancels = get(
        "SELECT count(*) AS n FROM claims WHERE userId=? AND releaseReason='user' AND createdAt>=?",
        userId,
        new Date(Date.now() - 86400000).toISOString(),
      ).n
      if (recentCancels >= 3) recordRisk(userId, 'frequent_cancel', '24 小时内主动取消认领 ' + recentCancels + ' 次')
    }
  } else run('UPDATE claims SET status=? WHERE id=?', b.status, c.id)
  contribution(userId, c.ideaId, c.version, start ? '开始开发' : '取消认领')
  return {}
}

function checkin(userId, b, ctx = {}) {
  const c = myClaim(userId, b.id)
  check(['claimed', 'building', 'changes'].includes(c.status), '当前认领状态不需要更新进度', 409)
  const note = str(b.note, 1000)
  check(note.length >= 5, '进度说明至少需要 5 个字，写清已完成、下一步和阻塞')
  const time = now()
  run('UPDATE claims SET lastCheckinAt=?,checkinCount=checkinCount+1 WHERE id=?', time, c.id)
  run(
    'INSERT INTO claim_updates(claimId,userId,note,viaAgent,createdAt) VALUES(?,?,?,?,?)',
    c.id,
    userId,
    note,
    ctx.viaAgent ? 1 : 0,
    time,
  )
  log(userId, '更新认领进度 #' + c.id + ' 创意 #' + c.ideaId + (ctx.viaAgent ? '（Agent API）' : ''))
  return { id: c.id }
}

function grantAccess(me, b) {
  const c = find(get('SELECT * FROM claims WHERE id=?', id(b.claimId)))
  const idea = find(get('SELECT * FROM ideas WHERE id=? AND hidden=0', c.ideaId))
  allowed(me.id === idea.authorId || me.admin)
  const value = bool(b.value)
  if (value) {
    check(c.status !== 'cancelled', '已取消的认领不能再授权查看材料', 409)
    run(
      `INSERT INTO idea_access_grants(ideaId,userId,grantedBy,grantedAt,revokedAt) VALUES(?,?,?,?,NULL)
       ON CONFLICT(ideaId,userId) DO UPDATE SET grantedBy=excluded.grantedBy,grantedAt=excluded.grantedAt,revokedAt=NULL`,
      idea.id,
      c.userId,
      me.id,
      now(),
    )
    log(me.id, '授权认领者 #' + c.userId + ' 查看创意 #' + idea.id + ' 的受保护材料')
  } else {
    run('UPDATE idea_access_grants SET revokedAt=? WHERE ideaId=? AND userId=? AND revokedAt IS NULL', now(), idea.id, c.userId)
    log(me.id, '撤销认领者 #' + c.userId + ' 对创意 #' + idea.id + ' 受保护材料的查看授权')
  }
  return {}
}
function submit(userId, b, ctx = {}) {
  const c = myClaim(userId, b.claimId)
  check(['building', 'changes'].includes(c.status), '请先开始开发，或等待验收结果', 409)
  const parentId = b.parentId ?? null
  if (parentId !== null) {
    const parent = work(parentId)
    check(parent.ideaId === c.ideaId && parent.status === 'approved', '请选择同一创意下已通过验收的来源成果')
  }
  const versionPayload = find(
    get('SELECT payload FROM versions WHERE ideaId=? AND version=?', c.ideaId, c.version),
  )
  const acceptance = readAcceptance(JSON.parse(versionPayload.payload))
  const contract = workContract(b, acceptance)
  const outcomes = contract.outcomes
  const demo = link(b.demo)
  const repo = link(b.repo)
  const source = sourceFields(b, true)
  const meta = agentMeta(b, ctx)
  const visibility = 'protected'
  const checklist = outcomes
    ? outcomes.map((o, i) => `${i + 1}. ${OUTCOME_LABELS[o.status]}：${o.actual}`).join('\n')
    : str(b.checklist)
  const evidence = outcomes
    ? outcomes
        .map((o, i) => `${i + 1}. ${OUTCOME_LABELS[o.status]}：${o.evidence || '未测，暂无证据'}`)
        .join('\n')
    : str(b.evidence)
  const payload = JSON.stringify({
    title: str(b.title, 100),
    description: str(b.description, 10000),
    demo,
    repo,
    evidence,
    usage: str(b.usage),
    checklist,
    outcomes,
    issues: str(b.issues, 3000, false),
    license: contract.license,
    version: str(b.version, 60),
    source: str(b.source, 3000, false),
    visibility,
    ...source,
    ...meta,
  })
  const submissionId = run(
    'INSERT INTO submissions(claimId,parentId,payload,createdAt) VALUES(?,?,?,?)',
    c.id,
    parentId,
    payload,
    now(),
  )
  bindArtifacts(userId, { scope: 'submission', ideaId: c.ideaId, version: c.version, submissionId }, b.artifactIds ?? [])
  if (ANTI_ABUSE_ON) {
    const attached = get('SELECT count(*) AS n FROM artifacts WHERE submissionId=?', submissionId).n
    check(attached > 0 || demo || repo, '交付不能只有文字：请至少上传一份交付物附件，或提供演示/仓库链接')
  }
  contribution(userId, c.ideaId, c.version, parentId ? '提交重构成果' : '提交成果', submissionId)
  run("UPDATE claims SET status='pending' WHERE id=?", c.id)
  log(userId, '成果进入待验收 #' + submissionId)
  const idea = get('SELECT id,authorId,payload FROM ideas WHERE id=?', c.ideaId)
  if (idea.authorId !== userId)
    notify(idea.authorId, userName(userId) + ' 提交了「' + ideaTitle(idea) + '」的成果 ' + str(b.version, 60) + '，等待验收', '#/idea/' + c.ideaId + '/' + submissionId)
  const pendingRequest = get('SELECT 1 FROM review_requests WHERE submissionId=?', submissionId)
  if (pendingRequest) run('DELETE FROM review_requests WHERE submissionId=?', submissionId)
  return { id: submissionId }
}
function review(me, b, ctx = {}) {
  const w = work(b.submissionId)
  const idea = live(w.ideaId)
  allowed(me.id !== w.userId)
  const capacity = me.id === idea.authorId ? 'author' : me.admin ? 'admin' : 'assigned'
  if (capacity === 'assigned') {
    allowed(get('SELECT 1 FROM eligible_assignments WHERE submissionId=? AND reviewerId=?', w.id, me.id))
  } else if (capacity === 'admin') {
    allowed(
      !get(
        "SELECT 1 FROM claims WHERE ideaId=? AND userId=? AND status!='cancelled'",
        idea.id,
        me.id,
      ) &&
        !get('SELECT 1 FROM works WHERE ideaId=? AND userId=?', idea.id, me.id),
    )
  }
  check(w.status === 'pending', '该成果已核验', 409)
  check(['changes', 'approved'].includes(b.result), '请选择核验结果')
  const versionRow = find(get('SELECT payload FROM versions WHERE ideaId=? AND version=?', w.ideaId, w.seedVersion))
  const acceptance = readAcceptance(JSON.parse(versionRow.payload))
  let findings = []
  let environment = str(b.environment ?? '', 300, false)
  const enforce = !acceptance.legacy && (ANTI_ABUSE_ON || b.findings !== undefined)
  if (enforce) {
    const needed = acceptance.criteria.length
    check(Array.isArray(b.findings), '请逐项填写核验结果与复现证据')
    check(b.findings.length === needed, `需逐项填写 ${needed} 条验收条件的核验结果`)
    findings = b.findings.map((f, i) => {
      check(f && typeof f === 'object' && !Array.isArray(f), `第 ${i + 1} 项核验格式不正确`)
      check(['passed', 'failed'].includes(f.status), `第 ${i + 1} 项请选择通过或未通过`)
      return {
        status: f.status,
        actual: str(f.actual, 2000),
        evidence: str(f.evidence, 2000),
      }
    })
    if (b.result === 'approved') {
      check(environment.length >= 2, '核验通过前请填写复现环境（系统、浏览器或运行方式）')
      check(findings.every((f) => f.status === 'passed'), '仍有验收条件未通过，不能判定通过')
    }
  }
  const evidenceText = str(b.evidence)
  const reviewId = run(
    'INSERT INTO reviews(submissionId,userId,result,evidence,createdAt,capacity,findings,environment) VALUES(?,?,?,?,?,?,?,?)',
    w.id,
    me.id,
    b.result,
    evidenceText,
    now(),
    capacity,
    JSON.stringify(findings),
    environment,
  )
  run('DELETE FROM reviewer_assignments WHERE submissionId=?', w.id)
  run('UPDATE claims SET status=? WHERE id=?', b.result, w.claimId)
  contribution(me.id, w.ideaId, w.seedVersion, b.result === 'approved' ? '核验通过' : '要求修改', w.id)
  notify(w.userId, '你的成果「' + JSON.parse(w.payload).title + '」' + (b.result === 'approved' ? '已通过验收' : '需要修改'), '#/idea/' + w.ideaId + '/' + w.id)
  if (b.result === 'approved') promoteStanding(w.userId)
  return { id: reviewId }
}
function moderate(me, b) {
  allowed(me.admin)
  const value = b.value === undefined ? undefined : bool(b.value)
  const target = id(b.id)
  let label
  switch (b.action) {
    case 'hideIdea':
    case 'feature': {
      const i = find(get('SELECT hidden FROM ideas WHERE id=? AND draft=0', target))
      if (b.action === 'hideIdea') {
        run('UPDATE ideas SET hidden=? WHERE id=?', value, target)
        label = value ? '隐藏创意' : '恢复创意'
      } else {
        check(!value || !i.hidden, '请先恢复创意')
        run(
          'UPDATE ideas SET featured=?,featuredUntil=? WHERE id=?',
          value,
          value ? new Date(Date.now() + 7 * 86400000).toISOString() : null,
          target,
        )
        label = value ? '设为精选' : '取消精选'
      }
      break
    }
    case 'hideSubmission':
      find(get('SELECT 1 FROM submissions WHERE id=?', target))
      run('UPDATE submissions SET hidden=? WHERE id=?', value, target)
      label = value ? '隐藏成果' : '恢复成果'
      break
    case 'disableUser':
      allowed(!find(get('SELECT admin FROM users WHERE id=?', target)).admin)
      run('UPDATE users SET disabled=? WHERE id=?', value, target)
      if (value) run('DELETE FROM reviewer_assignments WHERE reviewerId=?', target)
      run('DELETE FROM sessions WHERE userId=?', target)
      label = value ? '停用账号' : '恢复账号'
      break
    case 'closeReport':
      find(get('SELECT 1 FROM reports WHERE id=?', target))
      run('UPDATE reports SET closed=? WHERE id=?', value, target)
      label = value ? '关闭举报' : '重开举报'
      break
    case 'setStanding': {
      const u = find(get('SELECT id,admin,standing FROM users WHERE id=?', target))
      allowed(!u.admin)
      check(['new', 'trusted', 'restricted', 'frozen'].includes(b.standing), '账号权限状态不正确')
      check(u.standing !== b.standing, '账号状态未变化')
      run('UPDATE users SET standing=? WHERE id=?', b.standing, target)
      if (b.standing === 'frozen') run('DELETE FROM reviewer_assignments WHERE reviewerId=?', target)
      label = '账号权限 ' + u.standing + ' → ' + b.standing
      break
    }
    case 'resolveAppeal': {
      const ap = find(get('SELECT * FROM appeals WHERE id=?', target))
      check(ap.status === 'open', '该申诉已处理')
      const ok = bool(b.value)
      run(
        'UPDATE appeals SET status=?,resolvedAt=?,resolvedBy=?,resolution=? WHERE id=?',
        ok ? 'accepted' : 'rejected',
        now(),
        me.id,
        str(b.resolution ?? '', 500, false),
        ap.id,
      )
      if (ok) run("UPDATE users SET standing='new' WHERE id=? AND standing IN ('restricted','frozen')", ap.userId)
      label = '申诉 #' + ap.id + (ok ? ' 接受并恢复账号为普通新账号' : ' 驳回')
      break
    }
    default:
      check(false, '未知管理操作')
  }
  log(me.id, label + ' #' + target)
  return {}
}

function submitAppeal(uid, b) {
  const reason = str(b.reason, 1000)
  check(reason.length >= 10, '申诉理由至少需要 10 个字，请说明情况与希望复核的内容')
  check(!get("SELECT 1 FROM appeals WHERE userId=? AND status='open'", uid), '你已有待处理的申诉，请等待运营回复', 409)
  const appealId = run('INSERT INTO appeals(userId,reason,createdAt) VALUES(?,?,?)', uid, reason, now())
  log(uid, '提交申诉 #' + appealId)
  return { id: appealId }
}

function createAgentToken(uid, b) {
  const label = str(b.label, 40)
  check(label.length >= 2, '请给令牌起一个 2 至 40 字的名称')
  const allowedScopes = ['publish', 'claim', 'checkin']
  const wanted = Array.isArray(b.scopes) ? b.scopes : allowedScopes
  const scopes = [...new Set(wanted.filter((s) => allowedScopes.includes(s)))]
  check(scopes.length > 0, '至少选择一项智能体权限')
  check(get('SELECT count(*) AS n FROM agent_tokens WHERE userId=? AND revokedAt IS NULL', uid).n < 3, '有效令牌最多 3 个，请先撤销旧令牌', 409)
  const token = 'ir_agent_' + randomBytes(24).toString('base64url')
  const tokenHash = createHash('sha256').update(token).digest('hex')
  const id = run(
    'INSERT INTO agent_tokens(userId,label,scopes,tokenHash,createdAt) VALUES(?,?,?,?,?)',
    uid,
    label,
    scopes.join(','),
    tokenHash,
    now(),
  )
  log(uid, '创建官方 Agent 令牌 #' + id + ' ' + label)
  return { id, token, scopes, label }
}

function revokeAgentToken(uid, b) {
  const t = find(get('SELECT * FROM agent_tokens WHERE id=? AND userId=?', id(b.id), uid))
  check(!t.revokedAt, '该令牌已撤销', 409)
  run('UPDATE agent_tokens SET revokedAt=? WHERE id=?', now(), t.id)
  log(uid, '撤销官方 Agent 令牌 #' + t.id)
  return {}
}

export function act(path, me, b, ctx = {}) {
  check(me, '请登录后再试', 401)
  const uid = me.id
  throttle('write:' + uid, 150)
  sweepExpiredClaims()
  if (!ctx.viaAgent) observeClient(uid, ctx.headers, ctx.source)
  switch (path) {
    case 'profile':
      run('UPDATE users SET name=?,bio=? WHERE id=?', str(b.name, 30), str(b.bio, 300, false), uid)
      log(uid, '更新资料')
      return {}
    case 'idea':
      return save(uid, b, ctx)
    case 'claim':
      return claim(uid, b, ctx)
    case 'claim-status':
      return changeStatus(uid, b)
    case 'claim-checkin':
      return checkin(uid, b, ctx)
    case 'grant-access':
      return grantAccess(me, b)
    case 'submit':
      return submit(uid, b, ctx)
    case 'review':
      return review(me, b, ctx)
    case 'admin':
      return moderate(me, b)
    case 'appeal':
      return submitAppeal(uid, b)
    case 'agent-token':
      return createAgentToken(uid, b)
    case 'agent-token-revoke':
      return revokeAgentToken(uid, b)
    case 'favorite':
      live(b.ideaId)
      if (get('SELECT 1 FROM favorites WHERE userId=? AND ideaId=?', uid, b.ideaId))
        run('DELETE FROM favorites WHERE userId=? AND ideaId=?', uid, b.ideaId)
      else run('INSERT INTO favorites VALUES(?,?)', uid, b.ideaId)
      return {}
    case 'report': {
      check(['idea', 'submission'].includes(b.kind), '举报类型有误')
      const isIdea = b.kind === 'idea'
      live(isIdea ? b.targetId : work(b.targetId).ideaId)
      const categories = ['抄袭或未授权转载', '倒卖或许可证侵权', '虚假交付', '其他']
      const category = str(b.category ?? '其他', 30, false) || '其他'
      check(categories.includes(category), '举报类型不正确')
      const reportId = run(
        'INSERT INTO reports(userId,ideaId,submissionId,reason,category,createdAt) VALUES(?,?,?,?,?,?)',
        uid,
        isIdea ? b.targetId : null,
        isIdea ? null : b.targetId,
        str(b.reason),
        category,
        now(),
      )
      log(uid, '提交举报 #' + reportId)
      return { id: reportId }
    }
    case 'comment': {
      const idea = live(b.ideaId)
      const body = str(b.body, 2000)
      const commentId = run('INSERT INTO comments(ideaId,userId,body,createdAt) VALUES(?,?,?,?)', idea.id, uid, body, now())
      if (idea.authorId !== uid) notify(idea.authorId, userName(uid) + ' 评论了你的创意「' + ideaTitle(idea) + '」：' + body.slice(0, 80), '#/idea/' + idea.id)
      return { id: commentId }
    }
    case 'request-review': {
      const w = work(b.submissionId)
      const idea = live(w.ideaId)
      allowed(idea.authorId === uid && w.userId !== uid)
      check(w.status === 'pending', '只有待验收成果可以申请独立核验', 409)
      const note = str(b.note, 500)
      run(`INSERT INTO review_requests(submissionId,userId,note,createdAt) VALUES(?,?,?,?)
        ON CONFLICT(submissionId) DO UPDATE SET note=excluded.note,createdAt=excluded.createdAt`, w.id, uid, note, now())
      log(uid, '申请独立核验 #' + w.id)
      return {}
    }
    case 'notifications-read': {
      const row = b.id == null ? null : find(get('SELECT id FROM notifications WHERE id=? AND userId=?', id(b.id), uid))
      if (row) run('UPDATE notifications SET readAt=? WHERE id=?', now(), row.id)
      else run('UPDATE notifications SET readAt=? WHERE userId=? AND readAt IS NULL', now(), uid)
      return {}
    }
    default:
      check(false, '接口不存在', 404)
  }
}
