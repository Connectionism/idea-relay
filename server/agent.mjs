import { createHash } from 'node:crypto'
import { get, run, log, now, transaction } from './db.mjs'
import { ApiError, check } from './validate.mjs'
import { throttle, requestSource } from './auth.mjs'
import { act } from './actions.mjs'

const active = new Map()
const limit = 256 * 1024
const routes = {
  idea: { action: 'idea', scope: 'publish' },
  claim: { action: 'claim', scope: 'claim' },
  'claim-checkin': { action: 'claim-checkin', scope: 'checkin' },
}

async function readJson(req) {
  const chunks = []
  let size = 0
  for await (const chunk of req) {
    size += chunk.length
    check(size <= limit, '请求内容过大', 413)
    chunks.push(chunk)
  }
  let value
  try {
    value = JSON.parse(Buffer.concat(chunks).toString('utf8'))
  } catch {
    throw new ApiError('无法读取 JSON')
  }
  check(value && typeof value === 'object' && !Array.isArray(value), '请提交 JSON 对象')
  return value
}

// Official, audited automation: bearer token + scopes + per-token rate + per-account concurrency.
export async function agentApi(req, res, path) {
  check(req.method === 'POST', '官方 Agent API 仅支持 POST', 405)
  const match = /^Bearer\s+(ir_agent_[A-Za-z0-9_-]+)$/.exec(String(req.headers.authorization || ''))
  check(match, '缺少官方 Agent 令牌（Authorization: Bearer …）', 401)
  const tokenHash = createHash('sha256').update(match[1]).digest('hex')
  const token = get(
    `SELECT t.*,u.admin,u.disabled,u.standing,u.name FROM agent_tokens t JOIN users u ON u.id=t.userId
     WHERE t.tokenHash=?`,
    tokenHash,
  )
  check(token && !token.revokedAt && !token.disabled, '官方 Agent 令牌无效或已撤销', 401)
  check(token.standing !== 'frozen', '账号已被冻结，官方 Agent 操作已停用；可通过个人页申诉', 403)
  const route = routes[path]
  check(route, '官方 Agent API 接口不存在', 404)
  const scopes = String(token.scopes || '').split(',')
  check(scopes.includes(route.scope), '该令牌未授予此操作权限', 403)
  throttle('agent:token:' + token.id, 60)
  if (String(req.headers['content-type'] || '').split(';')[0].toLowerCase() !== 'application/json')
    throw new ApiError('仅接受 JSON', 415)
  const key = 'user:' + token.userId
  const running = active.get(key) || 0
  check(running < 2, '同一账号同时进行的智能体操作最多 2 个，请稍后重试', 429)
  active.set(key, running + 1)
  try {
    const payload = await readJson(req)
    return transaction(() => {
      run('UPDATE agent_tokens SET lastUsedAt=? WHERE id=?', now(), token.id)
      const user = { id: token.userId, name: token.name, admin: !!token.admin, standing: token.standing }
      const result = act(route.action, user, payload, {
        viaAgent: true,
        agentLabel: token.label,
        headers: req.headers,
        source: requestSource(req),
      })
      log(token.userId, '官方 Agent API：' + route.action + '（令牌 #' + token.id + ' ' + token.label + '）')
      return { ...result, automated: true, agent: token.label }
    })
  } finally {
    if (running === 0) active.delete(key)
    else active.set(key, running)
  }
}
