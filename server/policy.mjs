import { all, get, run, log, now } from './db.mjs'
import { check } from './validate.mjs'
import { weekStart } from './vib.mjs'

// Production defaults are strict. The RELAY_ANTI_ABUSE=off switch exists only for
// legacy fixture tests; dedicated policy tests run with enforcement on.
export const ANTI_ABUSE_ON = process.env.RELAY_ANTI_ABUSE !== 'off'
export const CHECKIN_GRACE_HOURS = Number(process.env.RELAY_CHECKIN_GRACE_HOURS ?? 72)
export const RAPID_CLAIM_MS = Number(process.env.RELAY_RAPID_CLAIM_MS ?? 3000)

export const LIMITS = Object.freeze({
  new: { publishPerDay: 2, publishPerWeek: 5, publishCooldownMin: 240, concurrentClaims: 1, claimsPer10Min: 3 },
  trusted: { publishPerDay: 5, publishPerWeek: 20, publishCooldownMin: 30, concurrentClaims: 3, claimsPer10Min: 8 },
  restricted: { publishPerDay: 1, publishPerWeek: 2, publishCooldownMin: 720, concurrentClaims: 1, claimsPer10Min: 1 },
  frozen: { publishPerDay: 0, publishPerWeek: 0, publishCooldownMin: 0, concurrentClaims: 0, claimsPer10Min: 0 },
})

export function limitsFor(standing) {
  return LIMITS[standing] || LIMITS.new
}

export function dayStart(ms = Date.now()) {
  const offset = 8 * 3600000
  const day = new Date(ms + offset)
  day.setUTCHours(0, 0, 0, 0)
  return new Date(day.getTime() - offset).toISOString()
}

export function publishViolation(standing, stats, ms = Date.now()) {
  const lim = limitsFor(standing)
  if (lim.publishPerDay === 0) return '账号已被冻结，暂时不能发布或认领；可通过个人页申诉'
  if (stats.day >= lim.publishPerDay) return `今日发布已达上限（${lim.publishPerDay} 条），请明天再试`
  if (stats.week >= lim.publishPerWeek) return `本周发布已达上限（${lim.publishPerWeek} 条），请下周再试`
  if (stats.lastPublishedAt) {
    const wait = Date.parse(stats.lastPublishedAt) + lim.publishCooldownMin * 60000 - ms
    if (wait > 0) return `发布冷却中，请约 ${Math.ceil(wait / 60000)} 分钟后再试`
  }
  return null
}

export function claimViolation(standing, stats, ageMs, isAuthor, ms = Date.now()) {
  const lim = limitsFor(standing)
  if (lim.concurrentClaims === 0) return { code: 403, message: '账号已被冻结，暂时不能认领；可通过个人页申诉' }
  if (stats.active >= lim.concurrentClaims) {
    return { code: 409, message: `同时进行中的认领最多 ${lim.concurrentClaims} 个，请先完成或更新已有认领` }
  }
  if (stats.recent >= lim.claimsPer10Min) {
    return { code: 429, message: '短时间认领过于频繁，已限速；请稍后再试或人工复核' }
  }
  if (!isAuthor && ageMs >= 0 && ageMs < RAPID_CLAIM_MS) {
    return { code: 409, message: '需求刚发布就被秒抢，已被拦截；平台禁止抢单脚本，请阅读后再认领' }
  }
  return null
}

export function claimExpired(claim, ms = Date.now(), graceHours = CHECKIN_GRACE_HOURS) {
  if (!['claimed', 'building', 'changes'].includes(claim.status)) return false
  const grace = graceHours * 3600000
  const last = Date.parse(claim.lastCheckinAt || claim.createdAt)
  if (Number.isFinite(last) && ms - last > grace) return true
  if (claim.etaDays) {
    const due = Date.parse(claim.createdAt) + (claim.etaDays * 24 + graceHours) * 3600000
    if (Number.isFinite(due) && ms > due) return true
  }
  return false
}

export function standingOf(userId) {
  return get('SELECT standing FROM users WHERE id=?', userId)?.standing || 'new'
}

export function assertPublishAllowed(userId) {
  if (!ANTI_ABUSE_ON) return
  const standing = standingOf(userId)
  const ms = Date.now()
  const row = get(
    `SELECT count(*) FILTER (WHERE createdAt>=?) AS day,
            count(*) FILTER (WHERE createdAt>=?) AS week,
            max(createdAt) AS lastPublishedAt
     FROM ideas WHERE authorId=? AND draft=0`,
    dayStart(ms),
    weekStart(ms),
    userId,
  )
  const problem = publishViolation(standing, row || { day: 0, week: 0, lastPublishedAt: null }, ms)
  check(!problem, problem, standing === 'frozen' ? 403 : 429)
}

export function assertClaimAllowed(userId, idea) {
  if (!ANTI_ABUSE_ON) return
  const standing = standingOf(userId)
  const ms = Date.now()
  const active = get(
    "SELECT count(*) AS n FROM claims WHERE userId=? AND status IN ('claimed','building','pending','changes')",
    userId,
  ).n
  const recent = get('SELECT count(*) AS n FROM claims WHERE userId=? AND createdAt>=?', userId, new Date(ms - 600000).toISOString()).n
  const problem = claimViolation(standing, { active, recent }, ms - Date.parse(idea.createdAt), userId === idea.authorId, ms)
  if (problem) {
    if (problem.message.includes('秒抢')) {
      recordRisk(userId, 'rapid_claim', '在创意发布 ' + Math.max(0, ms - Date.parse(idea.createdAt)) + 'ms 内尝试认领')
    }
    check(false, problem.message, problem.code)
  }
}

export function recordRisk(userId, type, detail, sourceKey = '', userAgent = '') {
  run(
    'INSERT INTO risk_events(userId,type,detail,sourceKey,userAgent,createdAt) VALUES(?,?,?,?,?,?)',
    userId ?? null,
    type,
    String(detail).slice(0, 500),
    String(sourceKey || '').slice(0, 100),
    String(userAgent || '').slice(0, 200),
    now(),
  )
}

const scriptLike = /curl|wget|python|node|undici|headless|playwright|puppeteer|axios|okhttp|go-http|java|bot\b/i
export function observeClient(userId, headers, sourceKey) {
  if (!ANTI_ABUSE_ON) return
  const ua = String(headers?.['user-agent'] || '')
  if (ua && ua.startsWith('Mozilla/') && !scriptLike.test(ua)) return
  const recent = get(
    'SELECT 1 FROM risk_events WHERE userId=? AND type=? AND createdAt>=? LIMIT 1',
    userId,
    'unlabeled_automation_suspected',
    new Date(Date.now() - 600000).toISOString(),
  )
  if (!recent) recordRisk(userId, 'unlabeled_automation_suspected', '浏览器操作缺少常见浏览器标识，建议改用官方 Agent API 并标注', sourceKey, ua || '(empty)')
}

export function sweepExpiredClaims(ms = Date.now()) {
  const rows = all("SELECT * FROM claims WHERE status IN ('claimed','building','changes')")
  let released = 0
  for (const claim of rows) {
    if (!claimExpired(claim, ms)) continue
    run("UPDATE claims SET status='cancelled', releaseReason='timeout' WHERE id=?", claim.id)
    run('UPDATE idea_access_grants SET revokedAt=? WHERE ideaId=? AND userId=? AND revokedAt IS NULL', now(), claim.ideaId, claim.userId)
    run("INSERT INTO claim_breaches(userId,claimId,reason,createdAt) VALUES(?,?,?,?)", claim.userId, claim.id, '超时未更新进度，认领自动释放', now())
    log(claim.userId, '认领超时释放 #' + claim.id + ' 创意 #' + claim.ideaId)
    released++
  }
  return released
}

export function promoteStanding(userId) {
  const user = get('SELECT standing FROM users WHERE id=?', userId)
  if (!user || user.standing !== 'new') return
  const approved = get(
    `SELECT 1 FROM works w JOIN reviews r ON r.submissionId=w.id
     WHERE w.userId=? AND r.result='approved' AND w.hidden=0 LIMIT 1`,
    userId,
  )
  if (!approved) return
  run("UPDATE users SET standing='trusted' WHERE id=? AND standing='new'", userId)
  log(userId, '信誉升级：可信账号（已有通过验收的交付）')
}
