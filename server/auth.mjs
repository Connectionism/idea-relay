import { createHash, randomBytes, scrypt, timingSafeEqual } from 'node:crypto'
import { appendFileSync, mkdirSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { promisify } from 'node:util'
import { run, get, log, now } from './db.mjs'
import { ApiError, check, str } from './validate.mjs'

const derive = promisify(scrypt)
const digest = (value) => createHash('sha256').update(value).digest('hex')
const isPublic = !!process.env.RELAY_PUBLIC_HOST
const cookieName = isPublic ? '__Host-relay' : process.env.RELAY_TRIAL === '1' ? 'relay_trial' : 'relay'
const maxAge = 7 * 24 * 60 * 60
const codeTtl = 10 * 60 * 1000
const codePepper = process.env.RELAY_CODE_PEPPER || 'relay-local-demo-code-pepper'
const outbox = fileURLToPath(new URL('../data/mail-outbox.log', import.meta.url))
const limits = new Map()
export function throttle(key, max, period = 60000) {
  const time = Date.now()
  let entry = limits.get(key)
  if (!entry || entry.until < time) {
    entry = { until: time + period, count: 0 }
    limits.set(key, entry)
  }
  check(++entry.count <= max, '请求太频繁，请稍后再试', 429)
  if (limits.size > 512) for (const [k, v] of limits) if (v.until < time) limits.delete(k)
}
export function requestSource(req) {
  const forwarded = req?.headers?.['x-forwarded-for']
  // The public app only listens on loopback behind Tailscale, which appends
  // the connecting address to the right of any client-supplied chain.
  const raw =
    (typeof forwarded === 'string' && forwarded.split(',').pop().trim()) ||
    req?.socket?.remoteAddress ||
    'unknown'
  return raw.replace(/^::ffff:/i, '')
}
export function authRateKeys(path, email, req) {
  const source = requestSource(req)
  return [
    [path === 'register' ? 'auth:register:' + source : 'auth:login:' + source, path === 'register' ? 30 : 60],
    ['auth:account:' + email, 10],
  ]
}
export function sessionDigest(req) {
  const token = req.headers.cookie
    ?.split(';')
    .map((v) => v.trim())
    .find((v) => v.startsWith(cookieName + '='))
    ?.split('=')[1]
  return token ? digest(token) : ''
}
export function viewer(token) {
  const user = get(
    `SELECT u.id,u.name,u.email,u.bio,u.admin,u.emailVerified,u.sandbox,u.standing FROM sessions s JOIN users u ON s.userId=u.id
    WHERE s.digest=? AND s.expires>? AND u.disabled=0`,
    token,
    Date.now(),
  )
  return user ? { ...user, admin: !!user.admin, emailVerified: !!user.emailVerified, sandbox: !!user.sandbox } : null
}
function cookie(token) {
  return (
    cookieName +
    '=' +
    token +
    '; HttpOnly; SameSite=Strict; Path=/; Max-Age=' +
    (token ? maxAge : 0) +
    (isPublic ? '; Secure' : '')
  )
}
export function logout(user, token, res) {
  run('DELETE FROM sessions WHERE digest=?', token)
  if (user) log(user.id, '退出登录')
  res.setHeader('Set-Cookie', cookie(''))
  return {}
}
const digestCode = (email, kind, code) => createHash('sha256').update(kind + ':' + email + ':' + code + ':' + codePepper).digest('hex')
const showCodes = () => isPublic || process.env.RELAY_SHOW_CODES === '1'
function newCode() {
  return String(100000 + (randomBytes(4).readUInt32BE(0) % 900000))
}
export async function issueCode(emailValue, kind) {
  check(['verify', 'reset'].includes(kind), '验证码类型无效')
  const email = str(emailValue, 254).toLowerCase()
  check(/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email), '邮箱格式不正确')
  throttle('code:account:' + email, 5, 10 * 60 * 1000)
  const user = get('SELECT id,email FROM users WHERE email=? AND disabled=0', email)
  // Same response whether or not the account exists.
  const result = { notice: '如果该邮箱可用，验证码已发送，10 分钟内有效' }
  if (!user) return result
  const code = newCode()
  run('UPDATE auth_codes SET usedAt=? WHERE userId=? AND kind=? AND usedAt IS NULL', now(), user.id, kind)
  run('INSERT INTO auth_codes(userId,kind,digest,expiresAt) VALUES(?,?,?,?)', user.id, kind, digestCode(email, kind, code), Date.now() + codeTtl)
  if (process.env.RELAY_MAIL_SINK !== 'memory') {
    mkdirSync(dirname(outbox), { recursive: true })
    appendFileSync(outbox, JSON.stringify({ at: now(), email, kind, code }) + '\n')
  }
  if (showCodes()) result.demoCode = code
  return result
}
function consumeCode(user, kind, code) {
  const row = get('SELECT id,digest,expiresAt FROM auth_codes WHERE userId=? AND kind=? AND usedAt IS NULL ORDER BY id DESC LIMIT 1', user.id, kind)
  if (!row || row.expiresAt < Date.now() || digestCode(user.email, kind, String(code)).length !== row.digest.length) throw new ApiError('验证码不正确或已过期')
  if (!timingSafeEqual(Buffer.from(digestCode(user.email, kind, String(code))), Buffer.from(row.digest))) throw new ApiError('验证码不正确或已过期')
  run('UPDATE auth_codes SET usedAt=? WHERE id=?', now(), row.id)
}
export function verifyEmail(user, body) {
  consumeCode(user, 'verify', body.code)
  run('UPDATE users SET emailVerified=1 WHERE id=?', user.id)
  log(user.id, '验证邮箱')
  return {}
}
export async function preparePasswordChange(user, token, body) {
  const current = typeof body.current === 'string' ? body.current : ''
  const next = body.password
  check(typeof next === 'string' && next.length >= 8 && next.length <= 100 && next.trim(), '新密码需要 8 至 100 个字符')
  const row = get('SELECT hash,salt FROM users WHERE id=? AND disabled=0', user.id)
  const oldHash = await derive(current, row.salt, 64, { N: 32768, r: 8, p: 3, maxmem: 64 * 1024 * 1024 })
  check(Boolean(row) && timingSafeEqual(oldHash, Buffer.from(row.hash, 'hex')), '当前密码不正确')
  const salt = randomBytes(16).toString('hex')
  const hash = await derive(next, salt, 64, { N: 32768, r: 8, p: 3, maxmem: 64 * 1024 * 1024 })
  return () => {
    run('UPDATE users SET hash=?,salt=? WHERE id=?', hash.toString('hex'), salt, user.id)
    run('DELETE FROM sessions WHERE userId=? AND digest<>?', user.id, token)
    log(user.id, '修改密码')
    return {}
  }
}
export async function prepareReset(body) {
  const email = str(body.email, 254).toLowerCase()
  const next = body.password
  check(typeof next === 'string' && next.length >= 8 && next.length <= 100 && next.trim(), '新密码需要 8 至 100 个字符')
  const user = get('SELECT id,email FROM users WHERE email=? AND disabled=0', email)
  check(user, '验证码不正确或已过期')
  consumeCode(user, 'reset', body.code)
  const salt = randomBytes(16).toString('hex')
  const hash = await derive(next, salt, 64, { N: 32768, r: 8, p: 3, maxmem: 64 * 1024 * 1024 })
  return () => {
    run('UPDATE users SET hash=?,salt=? WHERE id=?', hash.toString('hex'), salt, user.id)
    run('DELETE FROM sessions WHERE userId=?', user.id)
    log(user.id, '重置密码')
    return {}
  }
}
export async function prepareDelete(user, body) {
  const row = get('SELECT hash,salt,email FROM users WHERE id=? AND disabled=0', user.id)
  const pw = typeof body.password === 'string' ? body.password : ''
  const attempt = await derive(pw, row?.salt || 'missingaccount', 64, { N: 32768, r: 8, p: 3, maxmem: 64 * 1024 * 1024 })
  check(Boolean(row) && timingSafeEqual(attempt, Buffer.from(row.hash, 'hex')), '密码不正确')
  return () => {
    const stamp = now()
    run(`UPDATE users SET disabled=1,email=?,name='已注销用户',bio='',hash=?,salt=?,emailVerified=0,sandbox=1 WHERE id=?`, 'deleted-' + user.id + '@invalid.local', randomBytes(32).toString('hex'), randomBytes(16).toString('hex'), user.id)
    run('DELETE FROM sessions WHERE userId=?', user.id)
    run('DELETE FROM reviewer_assignments WHERE reviewerId=?', user.id)
    run('DELETE FROM review_requests WHERE submissionId IN (SELECT id FROM works WHERE userId=?)', user.id)
    run('DELETE FROM auth_codes WHERE userId=?', user.id)
    run('DELETE FROM favorites WHERE userId=?', user.id)
    run('UPDATE ideas SET hidden=1 WHERE authorId=?', user.id)
    run('UPDATE submissions SET hidden=1 WHERE claimId IN (SELECT id FROM claims WHERE userId=?)', user.id)
    run('UPDATE comments SET hidden=1 WHERE userId=?', user.id)
    run('DELETE FROM review_requests WHERE userId=?', user.id)
    log(null, '用户注销 #' + user.id + ' ' + stamp)
    return {}
  }
}
// Derive keys outside the transaction. Only the returned synchronous closure writes.
export async function prepareAuth(path, body, previous, res, req) {
  const email = str(body.email, 254).toLowerCase()
  check(/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email), '邮箱格式不正确')
  const pw = body.password
  check(typeof pw === 'string' && pw.length >= 8 && pw.length <= 100 && pw.trim(), '密码需要 8 至 100 个字符')
  for (const [key, max] of authRateKeys(path, email, req)) throttle(key, max)
  const register = path === 'register'
  if (register && isPublic) {
    throttle('beta:register:' + requestSource(req), 10)
    check(get('SELECT count(*) AS n FROM users').n < 100, '本轮体验名额已满', 429)
  }
  const name = register ? str(body.name, 30) : ''
  const user = register ? null : get('SELECT id,hash,salt FROM users WHERE email=?', email)
  const salt = user?.salt || randomBytes(16).toString('hex')
  const hash = await derive(pw, salt, 64, { N: 32768, r: 8, p: 3, maxmem: 64 * 1024 * 1024 })
  return () => {
    let userId
    if (register) {
      // Check again under the write lock because password hashing is asynchronous.
      if (isPublic) check(get('SELECT count(*) AS n FROM users').n < 100, '本轮体验名额已满', 429)
      check(!get('SELECT 1 FROM users WHERE email=?', email), '该邮箱已注册', 409)
      userId = run(
        'INSERT INTO users(name,email,hash,salt,createdAt,sandbox) VALUES(?,?,?,?,?,?)',
        name,
        email,
        hash.toString('hex'),
        salt,
        now(),
        isPublic ? 1 : 0,
      )
    } else {
      const valid =
        user &&
        timingSafeEqual(hash, Buffer.from(user.hash, 'hex')) &&
        get('SELECT 1 FROM users WHERE id=? AND disabled=0', user.id)
      if (!valid) {
        log(user?.id || null, '登录失败')
        res.statusCode = 401
        return { error: '邮箱或密码不正确，或账号不可用' }
      }
      userId = user.id
    }
    const token = randomBytes(32).toString('hex')
    run('DELETE FROM sessions WHERE expires<=? OR digest=?', Date.now(), previous)
    run('INSERT INTO sessions VALUES(?,?,?)', digest(token), userId, Date.now() + maxAge * 1000)
    res.setHeader('Set-Cookie', cookie(token))
    log(userId, register ? '注册' : '登录')
    return { id: userId }
  }
}
