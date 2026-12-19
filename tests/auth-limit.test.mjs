import test from 'node:test'
import assert from 'node:assert/strict'
process.env.DB_PATH = ':memory:'
const { authRateKeys, requestSource, throttle } = await import('../server/auth.mjs')

const req = (xff, ip = '127.0.0.1') => ({
  headers: typeof xff === 'string' ? { 'x-forwarded-for': xff } : {},
  socket: { remoteAddress: ip },
})

test('登录限流按来源隔离，不再共享全局 auth 桶', () => {
  const a = authRateKeys('login', 'a@example.invalid', req('203.0.113.9'))
  const b = authRateKeys('login', 'b@example.invalid', req('198.51.100.7'))
  assert.equal(a.some(([key]) => key === 'auth'), false)
  assert.equal(a[0][0] !== b[0][0], true)
  assert.deepEqual(a[0], ['auth:login:203.0.113.9', 60])
  assert.deepEqual(a[1], ['auth:account:a@example.invalid', 10])
  for (let i = 0; i < 60; i++) throttle(a[0][0], a[0][1])
  assert.throws(() => throttle(a[0][0], a[0][1]), /请求太频繁/)
  assert.doesNotThrow(() => throttle(b[0][0], b[0][1]), '另一个来源仍能登录')
  assert.doesNotThrow(() => throttle('auth:account:b@example.invalid', 10), '另一个账号仍能登录')
})

test('同一账号跨来源共享受保护配额；代理链只取 Tailscale 追加的最右地址', () => {
  const one = authRateKeys('login', 'same@example.invalid', req('spoofed, 203.0.113.9'))
  const two = authRateKeys('login', 'same@example.invalid', req('198.51.100.7'))
  assert.equal(one[0][0] === two[0][0], false)
  assert.equal(one[1][0] === two[1][0], true)
  for (let i = 0; i < 10; i++) throttle(one[1][0], one[1][1])
  assert.throws(() => throttle(two[1][0], two[1][1]), /请求太频繁/)
  assert.equal(requestSource(req('spoofed, 203.0.113.9')), '203.0.113.9')
  assert.equal(requestSource(req(undefined, '::ffff:127.0.0.1')), '127.0.0.1')
  assert.equal(requestSource({}), 'unknown')
})

test('注册来源桶与公开体验名额桶独立，本机开发注册仍有独立额度', () => {
  const reg = authRateKeys('register', 'new@example.invalid', req('203.0.113.10'))
  assert.equal(reg[0][0], 'auth:register:203.0.113.10')
  assert.equal(reg[0][1], 30)
  assert.equal(reg[1][0], 'auth:account:new@example.invalid')
})
