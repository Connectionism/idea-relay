import { all, get, run, log, now, transaction } from './db.mjs'
import { check, id, str } from './validate.mjs'

// This module is only imported by the local operator CLI. It is never routed over HTTP.
export function snapshot() {
  return transaction(
    () => ({
      users: all(`SELECT u.id,u.name,u.disabled,u.admin,e.kind FROM users u
      LEFT JOIN metric_exclusions e ON u.id=e.userId ORDER BY u.id`),
      pending: all(`SELECT w.id,w.userId,i.authorId,json_extract(w.payload,'$.title') title,
      json_extract(w.payload,'$.version') version,a.reviewerId,w.ideaId,
      CASE WHEN rr.submissionId IS NULL THEN 0 ELSE 1 END requested,rr.note requestNote
      FROM works w JOIN ideas i ON i.id=w.ideaId
      LEFT JOIN eligible_assignments a ON w.id=a.submissionId
      LEFT JOIN review_requests rr ON rr.submissionId=w.id
      WHERE w.status='pending' AND w.hidden=0 AND i.hidden=0 AND i.draft=0 ORDER BY w.id`),
      reports: all(`SELECT r.id,r.reason,r.closed,r.ideaId,r.submissionId,
      coalesce(i.hidden,s.hidden) hidden,
      json_extract(coalesce(i.payload,s.payload),'$.title') title
      FROM reports r LEFT JOIN ideas i ON i.id=r.ideaId
      LEFT JOIN submissions s ON s.id=r.submissionId ORDER BY r.closed,r.id DESC`),
      logs: all(
        "SELECT createdAt,action FROM logs WHERE userId IS NULL AND action LIKE '本机运营 %' ORDER BY id DESC LIMIT 20",
      ),
    }),
    true,
  )
}

function assign(submissionId, reviewerId) {
  const w = get(
    `SELECT w.id,w.ideaId,w.userId,i.authorId FROM works w JOIN ideas i ON i.id=w.ideaId
    WHERE w.id=? AND w.status='pending' AND w.hidden=0 AND i.hidden=0 AND i.draft=0`,
    submissionId,
  )
  check(w, '仅能选择当前可见、尚未验收的成果')
  if (reviewerId === null) {
    const prior = get('SELECT reviewerId FROM reviewer_assignments WHERE submissionId=?', submissionId)
    check(prior, '该成果尚未指派')
    run('DELETE FROM reviewer_assignments WHERE submissionId=?', submissionId)
    return '撤销成果 #' + submissionId + ' 的核验者 #' + prior.reviewerId
  }
  id(reviewerId)
  check(
    !get('SELECT 1 FROM reviewer_assignments WHERE submissionId=?', submissionId),
    '已指派，请先撤销旧指派',
  )
  check(get('SELECT 1 FROM users WHERE id=?', reviewerId), '账号不存在')
  run('INSERT INTO reviewer_assignments VALUES(?,?,?)', submissionId, reviewerId, now())
  // Reuse exactly the same eligibility rules as the HTTP review action. Failure rolls back the insert.
  check(
    get('SELECT 1 FROM eligible_assignments WHERE submissionId=? AND reviewerId=?', submissionId, reviewerId),
    '不可指派给作者、参与者、管理员、停用、团队或测试账号',
  )
  return '指派成果 #' + submissionId + ' 给核验者 #' + reviewerId
}

function flag(userId, kind) {
  check(get('SELECT 1 FROM users WHERE id=?', userId), '账号不存在')
  check(['team', 'test', null].includes(kind), '标记无效')
  const old = get('SELECT kind FROM metric_exclusions WHERE userId=?', userId)?.kind || null
  check(kind !== old, '标记未变化')
  if (kind) {
    run(
      `INSERT INTO metric_exclusions VALUES(?,?,?)
      ON CONFLICT(userId) DO UPDATE SET kind=excluded.kind,setAt=excluded.setAt`,
      userId,
      kind,
      now(),
    )
    run('DELETE FROM reviewer_assignments WHERE reviewerId=?', userId)
  } else run('DELETE FROM metric_exclusions WHERE userId=?', userId)
  return '账号 #' + userId + ' 统计标记 ' + (old || '无') + ' → ' + (kind || '无')
}

function resolveReport(reportId, mode) {
  const r = get('SELECT * FROM reports WHERE id=?', reportId)
  check(r, '举报不存在')
  const idea = r.ideaId !== null
  const target = idea ? r.ideaId : r.submissionId
  const label = (idea ? '创意' : '成果') + ' #' + target
  const table = idea ? 'ideas' : 'submissions'
  const hidden = get('SELECT hidden FROM ' + table + ' WHERE id=?', target).hidden
  const commands = { close: '结案', reopen: '重开', hide: '隐藏并结案', restore: '恢复内容' }
  check(Object.hasOwn(commands, mode), '处置方式无效')
  if (mode === 'hide' || mode === 'restore') {
    check(mode === 'hide' ? !hidden : hidden, '内容状态已变化，重新查看后再操作')
    run('UPDATE ' + table + ' SET hidden=? WHERE id=?', Number(mode === 'hide'), target)
  }
  if (mode !== 'restore') {
    if (mode !== 'hide') check(mode === 'close' ? !r.closed : r.closed, '举报状态已变化')
    run('UPDATE reports SET closed=? WHERE id=?', Number(mode !== 'reopen'), reportId)
  }
  return '举报 #' + reportId + ' · ' + label + ' · ' + commands[mode]
}

export function applyDecision(change) {
  return transaction(() => {
    const target = id(change.target)
    const reason = str(change.reason, 300)
    let summary
    switch (change.action) {
      case 'assign':
        summary = assign(target, change.reviewerId)
        break
      case 'flag':
        summary = flag(target, change.kind)
        break
      case 'report':
        summary = resolveReport(target, change.mode)
        break
      default:
        check(false, '不支持的操作')
    }
    log(null, '本机运营 ' + summary + ' · ' + reason)
    return summary
  })
}
