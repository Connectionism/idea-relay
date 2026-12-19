import { createServer } from 'node:http'
import { resolve } from 'node:path'
import { base, run, transaction } from './db.mjs'
import { ApiError, check } from './validate.mjs'
import { sessionDigest, viewer, prepareAuth, logout, issueCode, verifyEmail, preparePasswordChange, prepareReset, prepareDelete, requestSource } from './auth.mjs'
import { adminData, state } from './state.mjs'
import { act } from './actions.mjs'
import { createStaticHandler } from './static.mjs'
import { sweepExpiredClaims } from './policy.mjs'
import { uploadArtifact, serveArtifact } from './artifacts.mjs'
import { agentApi } from './agent.mjs'

const port = Number(process.env.PORT ?? 4173)
const publicHost = process.env.RELAY_PUBLIC_HOST
if (publicHost && (!/^[a-z0-9-]+\.[a-z0-9-]+\.ts\.net$/.test(publicHost) || process.env.DB_PATH !== 'data/public.sqlite')) {
  throw Error('公开模式仅使用独立数据库和指定 HTTPS 域名')
}
if (publicHost) run('UPDATE users SET sandbox=1 WHERE sandbox=0')
const limit = 256 * 1024

async function body(req) {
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

async function api(req, res, path) {
  if (publicHost) check(path !== 'admin', '管理仅限本机', 403)
  const token = sessionDigest(req)
  if (req.method === 'GET') {
    if (path === 'state' || path === 'admin') transaction(() => sweepExpiredClaims())
    return transaction(() => {
      const me = viewer(token)
      if (path === 'state') return state(me)
      if (path === 'admin') return adminData(me)
      throw new ApiError('接口不存在', 404)
    }, true)
  }
  check(req.method === 'POST', '不支持的请求方式', 405)
  check(
    req.headers.origin === (publicHost ? 'https://' + publicHost : 'http://' + req.headers.host) && req.headers['x-relay'] === '1',
    '请从本站发起操作',
    403,
  )
  check(req.headers['content-type']?.split(';')[0].toLowerCase() === 'application/json', '仅接受 JSON', 415)
  const payload = await body(req)
  if (path === 'login' || path === 'register')
    return transaction(await prepareAuth(path, payload, token, res, req))
  if (path === 'reset-request') return issueCode(payload.email, 'reset')
  if (path === 'reset-password') return transaction(await prepareReset(payload))
  const actor = viewer(token)
  if (path === 'code-verify' || path === 'verify-email' || path === 'change-password' || path === 'delete-account') {
    check(actor, '请登录后再试', 401)
    if (path === 'code-verify') return issueCode(actor.email, 'verify')
    if (path === 'verify-email') return transaction(() => verifyEmail(actor, payload))
    if (path === 'change-password') return transaction(await preparePasswordChange(actor, token, payload))
    return transaction(await prepareDelete(actor, payload))
  }
  return transaction(() => {
    const user = viewer(token)
    if (path === 'logout') return logout(user, token, res)
    return act(path, user, payload, { headers: req.headers, source: requestSource(req) })
  })
}

function sameOrigin(req) {
  return (
    req.headers.origin === (publicHost ? 'https://' + publicHost : 'http://' + req.headers.host) &&
    req.headers['x-relay'] === '1'
  )
}

const serve = createStaticHandler(resolve(base, 'dist'))

const server = createServer(async (req, res) => {
  res.setHeader('Cache-Control', 'no-store')
  res.setHeader('Content-Type', 'application/json; charset=utf-8')
  res.setHeader('X-Content-Type-Options', 'nosniff')
  res.setHeader('Referrer-Policy', 'no-referrer')
  res.setHeader('Cross-Origin-Resource-Policy', 'same-origin')
  res.setHeader(
    'Content-Security-Policy',
    "default-src 'self'; img-src 'self' data:; style-src 'self' 'unsafe-inline'; object-src 'none'; base-uri 'none'; frame-ancestors 'none'; form-action 'self'",
  )
  try {
    // Vite's same-origin dev proxy preserves Host, including its own loopback port.
    if (publicHost) {
      check(req.headers.host === publicHost, '域名不匹配', 403)
      res.setHeader('X-Robots-Tag', 'noindex, nofollow')
    } else {
      check(/^(127\.0\.0\.1|localhost)(:\d{1,5})?$/.test(req.headers.host), '仅允许本机访问', 403)
    }
    const path = new URL(req.url, 'http://127.0.0.1').pathname
    if (path === '/api/upload') {
      check(req.method === 'POST', '不支持的请求方式', 405)
      check(sameOrigin(req), '请从本站发起操作', 403)
      const user = viewer(sessionDigest(req))
      const result = await uploadArtifact(req, user)
      res.end(JSON.stringify(result))
    } else if (path.startsWith('/api/artifact/')) {
      check(req.method === 'GET' || req.method === 'HEAD', '不支持的请求方式', 405)
      await serveArtifact(req, res, path.slice('/api/artifact/'.length))
    } else if (path.startsWith('/api/agent/')) {
      const result = await agentApi(req, res, path.slice('/api/agent/'.length))
      res.end(JSON.stringify(result))
    } else if (path.startsWith('/api/')) {
      const result = await api(req, res, path.slice(5))
      res.end(JSON.stringify(result))
    } else {
      check(req.method === 'GET' || req.method === 'HEAD', '不支持的请求方式', 405)
      await serve(req, res, path)
    }
  } catch (error) {
    if (!(error instanceof ApiError)) console.error('Server error:', error.code || error.name)
    res.statusCode = error instanceof ApiError ? error.status : 500
    res.end(JSON.stringify({ error: error instanceof ApiError ? error.message : '服务器暂时不可用' }))
  }
})
server.requestTimeout = 20000
server.headersTimeout = 12000
server.listen(port, '127.0.0.1', () => console.log('http://127.0.0.1:' + server.address().port))
