import { test } from 'node:test'
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises'
import { request as httpRequest } from 'node:http'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { fileURLToPath } from 'node:url'
import { brotliDecompressSync, gunzipSync } from 'node:zlib'
import {
  COMPRESS_MIN_BYTES,
  HTML_COMPRESS_MIN_BYTES,
  createCompressionCache,
  createStaticHandler,
  negotiateEncoding,
} from '../server/static.mjs'

const root = fileURLToPath(new URL('../', import.meta.url))
const dist = join(root, 'dist')

function decompress(encoding, body) {
  return encoding === 'br' ? brotliDecompressSync(body) : gunzipSync(body)
}

test('Accept-Encoding 协商（纯函数）', () => {
  assert.equal(negotiateEncoding(undefined), null)
  assert.equal(negotiateEncoding(''), null)
  assert.equal(negotiateEncoding('identity'), null)
  assert.equal(negotiateEncoding('br, gzip'), 'br')
  assert.equal(negotiateEncoding('gzip;q=0.9, br;q=0.4'), 'gzip')
  assert.equal(negotiateEncoding('gzip;q=0.4, br;q=0.9'), 'br')
  assert.equal(negotiateEncoding('gzip;q=0.8, br;q=0.8'), 'br')
  assert.equal(negotiateEncoding('br;q=0, gzip'), 'gzip')
  assert.equal(negotiateEncoding('br;q=0, gzip;q=0'), null)
  assert.equal(negotiateEncoding('*'), 'br')
  assert.equal(negotiateEncoding('gzip;q=0, *'), 'br')
  assert.equal(negotiateEncoding('*;q=0'), null)
  assert.equal(negotiateEncoding('identity;q=1, gzip;q=0.5'), null)
  assert.equal(negotiateEncoding('x-gzip'), 'gzip')
  assert.equal(negotiateEncoding('gzip;q=bogus'), null)
  assert.ok(COMPRESS_MIN_BYTES === 1024)
  assert.ok(HTML_COMPRESS_MIN_BYTES < COMPRESS_MIN_BYTES)
})

test('压缩缓存按文件元数据与编码区分、命中不重压且有界', async (t) => {
  const dir = await mkdtemp(join(tmpdir(), 'relay-static-cache-'))
  t.after(() => rm(dir, { recursive: true, force: true, maxRetries: 4, retryDelay: 200 }))
  const file = join(dir, 'sample.txt')
  const content = Buffer.from('压缩缓存验证。'.repeat(400))
  assert.ok(content.length >= COMPRESS_MIN_BYTES)
  await writeFile(file, content)
  const store = createCompressionCache({ maxBytes: 1024 * 1024, maxEntries: 4 })
  let gets = 0
  let sets = 0
  const cache = {
    get(key) {
      gets++
      return store.get(key)
    },
    set(key, value) {
      sets++
      return store.set(key, value)
    },
  }
  const serve = createStaticHandler(dir, { cache })
  async function call(path, encoding) {
    const headers = {}
    let body = Buffer.alloc(0)
    const req = { method: 'GET', headers: { 'accept-encoding': encoding } }
    const res = {
      setHeader(key, value) {
        headers[key.toLowerCase()] = value
      },
      end(chunk) {
        body = chunk ? Buffer.from(chunk) : Buffer.alloc(0)
      },
    }
    await serve(req, res, path)
    return { headers, body }
  }
  const first = await call('/sample.txt', 'gzip')
  const second = await call('/sample.txt', 'gzip')
  assert.equal(first.headers['content-encoding'], 'gzip')
  assert.equal(sets, 1)
  assert.equal(gets, 2)
  assert.deepEqual(second.body, first.body)
  assert.deepEqual(gunzipSync(second.body), content)
  const third = await call('/sample.txt', 'br')
  assert.equal(third.headers['content-encoding'], 'br')
  assert.equal(sets, 2)
  assert.deepEqual(brotliDecompressSync(third.body), content)
  const changed = Buffer.concat([content, Buffer.from('变长')])
  await writeFile(file, changed)
  const fourth = await call('/sample.txt', 'gzip')
  assert.equal(sets, 3)
  assert.equal(Number(fourth.headers['content-length']), fourth.body.length)
  assert.deepEqual(gunzipSync(fourth.body), changed)
  const bounded = createCompressionCache({ maxBytes: 10, maxEntries: 2 })
  bounded.set('a', Buffer.alloc(6))
  assert.equal(bounded.size, 1)
  bounded.set('b', Buffer.alloc(6))
  assert.equal(bounded.size, 1)
  assert.equal(bounded.get('a'), undefined)
  assert.equal(bounded.bytes, 6)
  assert.equal(bounded.set('c', Buffer.alloc(11)).length, 11)
  assert.equal(bounded.get('c'), undefined)
  assert.equal(bounded.bytes, 6)
})

test('真实 server 静态资源压缩、缓存头与 API 回归', async (t) => {
  const dir = await mkdtemp(join(tmpdir(), 'relay-static-http-'))
  const env = { ...process.env, DB_PATH: join(dir, 'static.sqlite'), PORT: '0' }
  delete env.RELAY_PUBLIC_HOST
  let service, origin
  let stderr = ''
  async function stop() {
    if (service && service.exitCode === null && service.signalCode === null) {
      const exit = once(service, 'exit')
      service.kill()
      await exit
    }
  }
  t.after(async () => {
    await stop()
    await rm(dir, { recursive: true, force: true, maxRetries: 4, retryDelay: 200 })
  })
  await new Promise((resolve, reject) => {
    service = spawn(process.execPath, ['server/index.mjs'], {
      cwd: root,
      env,
      stdio: ['ignore', 'pipe', 'pipe'],
      windowsHide: true,
    })
    service.stderr.on('data', (chunk) => {
      stderr += String(chunk)
    })
    let out = ''
    const timer = setTimeout(() => reject(new Error('server 启动超时: ' + stderr)), 15000)
    service.stdout.on('data', (chunk) => {
      out += String(chunk)
      const match = out.match(/http:\/\/127\.0\.0\.1:\d+/)
      if (match) {
        clearTimeout(timer)
        origin = match[0]
        resolve()
      }
    })
    service.once('exit', (code, signal) => {
      clearTimeout(timer)
      reject(new Error(`server 提前退出 code=${code} signal=${signal}: ${stderr}`))
    })
    service.once('error', (error) => {
      clearTimeout(timer)
      reject(error)
    })
  }).catch(async (error) => {
    await stop()
    throw error
  })

  function request(path, { method = 'GET', headers = {} } = {}) {
    return new Promise((resolve, reject) => {
      const req = httpRequest(new URL(path, origin), { method, headers }, (res) => {
        const chunks = []
        res.on('data', (chunk) => chunks.push(chunk))
        res.on('end', () =>
          resolve({ status: res.statusCode, headers: res.headers, body: Buffer.concat(chunks) }),
        )
      })
      req.setTimeout(8000, () => req.destroy(new Error('请求超时: ' + path)))
      req.on('error', reject)
      req.end()
    })
  }

  const assetNames = await readdir(join(dist, 'assets'))
  const jsName = assetNames.find((name) => /^index-.*\.js$/.test(name))
  const cssName = assetNames.find((name) => /^index-.*\.css$/.test(name))
  assert.ok(jsName && cssName, '缺少构建产物，请先运行 npm run build')
  const [htmlRaw, jsRaw, cssRaw, relayRaw, seedsRaw, markRaw] = await Promise.all([
    readFile(join(dist, 'index.html')),
    readFile(join(dist, 'assets', jsName)),
    readFile(join(dist, 'assets', cssName)),
    readFile(join(dist, 'relay.webp')),
    readFile(join(dist, 'seeds.webp')),
    readFile(join(dist, 'mark.svg')),
  ])
  const jsPath = '/assets/' + jsName
  const cssPath = '/assets/' + cssName
  const securityHeaders = (headers) => {
    assert.equal(headers['x-content-type-options'], 'nosniff')
    assert.equal(headers['referrer-policy'], 'no-referrer')
    assert.equal(headers['cross-origin-resource-policy'], 'same-origin')
    assert.match(headers['content-security-policy'], /default-src 'self'/)
  }

  await t.test('JS：gzip/br 字节一致、q 值、identity、HEAD 与安全头', async () => {
    const gzip = await request(jsPath, { headers: { 'Accept-Encoding': 'gzip' } })
    assert.equal(gzip.status, 200)
    assert.equal(gzip.headers['content-encoding'], 'gzip')
    assert.equal(gzip.headers['content-type'], 'text/javascript; charset=utf-8')
    assert.equal(gzip.headers['cache-control'], 'public, max-age=31536000, immutable')
    assert.match(gzip.headers.vary, /Accept-Encoding/i)
    assert.equal(Number(gzip.headers['content-length']), gzip.body.length)
    assert.ok(gzip.body.length < jsRaw.length)
    assert.deepEqual(gunzipSync(gzip.body), jsRaw)
    securityHeaders(gzip.headers)

    const br = await request(jsPath, { headers: { 'Accept-Encoding': 'br' } })
    assert.equal(br.status, 200)
    assert.equal(br.headers['content-encoding'], 'br')
    assert.equal(br.headers['cache-control'], 'public, max-age=31536000, immutable')
    assert.match(br.headers.vary, /Accept-Encoding/i)
    assert.equal(Number(br.headers['content-length']), br.body.length)
    assert.ok(br.body.length < jsRaw.length)
    assert.deepEqual(brotliDecompressSync(br.body), jsRaw)

    const cases = [
      ['gzip;q=0.9, br;q=0.4', 'gzip'],
      ['gzip;q=0.4, br;q=0.9', 'br'],
      ['gzip;q=0.8, br;q=0.8', 'br'],
      ['br;q=0, gzip;q=0.5', 'gzip'],
      ['gzip;q=0, br;q=0', undefined],
      ['*', 'br'],
      ['identity', undefined],
      ['', undefined],
    ]
    for (const [accept, expected] of cases) {
      const res = await request(jsPath, { headers: { 'Accept-Encoding': accept } })
      assert.equal(res.status, 200)
      assert.equal(res.headers['content-encoding'], expected, `Accept-Encoding: ${accept}`)
      assert.match(res.headers.vary, /Accept-Encoding/i)
      assert.equal(Number(res.headers['content-length']), res.body.length)
      assert.deepEqual(expected ? decompress(expected, res.body) : res.body, jsRaw)
    }

    const noHeader = await request(jsPath)
    assert.equal(noHeader.status, 200)
    assert.equal(noHeader.headers['content-encoding'], undefined)
    assert.match(noHeader.headers.vary, /Accept-Encoding/i)
    assert.equal(Number(noHeader.headers['content-length']), jsRaw.length)
    assert.deepEqual(noHeader.body, jsRaw)

    const head = await request(jsPath, { method: 'HEAD', headers: { 'Accept-Encoding': 'br' } })
    assert.equal(head.status, 200)
    assert.equal(head.body.length, 0)
    assert.equal(head.headers['content-encoding'], 'br')
    assert.equal(Number(head.headers['content-length']), br.body.length)
    assert.equal(head.headers['cache-control'], 'public, max-age=31536000, immutable')
    assert.match(head.headers.vary, /Accept-Encoding/i)
    securityHeaders(head.headers)
  })

  await t.test('CSS：gzip/br 字节一致且保持 immutable', async () => {
    for (const encoding of ['gzip', 'br']) {
      const res = await request(cssPath, { headers: { 'Accept-Encoding': encoding } })
      assert.equal(res.status, 200)
      assert.equal(res.headers['content-encoding'], encoding)
      assert.equal(res.headers['content-type'], 'text/css; charset=utf-8')
      assert.equal(res.headers['cache-control'], 'public, max-age=31536000, immutable')
      assert.match(res.headers.vary, /Accept-Encoding/i)
      assert.equal(Number(res.headers['content-length']), res.body.length)
      assert.ok(res.body.length < cssRaw.length)
      assert.deepEqual(decompress(encoding, res.body), cssRaw)
    }
  })

  await t.test('HTML：入口文档压缩且保持 no-cache', async () => {
    assert.ok(htmlRaw.length >= HTML_COMPRESS_MIN_BYTES && htmlRaw.length < COMPRESS_MIN_BYTES)
    for (const encoding of ['br', 'gzip']) {
      const res = await request('/', { headers: { 'Accept-Encoding': encoding } })
      assert.equal(res.status, 200)
      assert.equal(res.headers['content-encoding'], encoding)
      assert.equal(res.headers['content-type'], 'text/html; charset=utf-8')
      assert.equal(res.headers['cache-control'], 'no-cache')
      assert.match(res.headers.vary, /Accept-Encoding/i)
      assert.equal(Number(res.headers['content-length']), res.body.length)
      assert.ok(res.body.length < htmlRaw.length)
      assert.deepEqual(decompress(encoding, res.body), htmlRaw)
      securityHeaders(res.headers)
    }
  })

  await t.test('图片不压缩并改为可缓存；小 SVG 低于阈值不压缩', async () => {
    for (const [path, raw] of [
      ['/relay.webp', relayRaw],
      ['/seeds.webp', seedsRaw],
    ]) {
      const res = await request(path, { headers: { 'Accept-Encoding': 'br, gzip' } })
      assert.equal(res.status, 200)
      assert.equal(res.headers['content-encoding'], undefined)
      assert.equal(res.headers['content-type'], 'image/webp')
      assert.equal(res.headers['cache-control'], 'public, max-age=86400')
      assert.equal(Number(res.headers['content-length']), raw.length)
      assert.deepEqual(res.body, raw)
    }
    assert.ok(markRaw.length < COMPRESS_MIN_BYTES)
    const svg = await request('/mark.svg', { headers: { 'Accept-Encoding': 'br, gzip' } })
    assert.equal(svg.status, 200)
    assert.equal(svg.headers['content-encoding'], undefined)
    assert.equal(svg.headers['content-type'], 'image/svg+xml')
    assert.equal(svg.headers['cache-control'], 'public, max-age=86400')
    assert.match(svg.headers.vary, /Accept-Encoding/i)
    assert.equal(Number(svg.headers['content-length']), markRaw.length)
    assert.deepEqual(svg.body, markRaw)
  })

  await t.test('API 仍为未压缩 JSON、no-store，并保留安全头；404 不回归', async () => {
    const api = await request('/api/state', { headers: { 'Accept-Encoding': 'br, gzip' } })
    assert.equal(api.status, 200)
    assert.equal(api.headers['content-type'], 'application/json; charset=utf-8')
    assert.equal(api.headers['cache-control'], 'no-store')
    assert.equal(api.headers['content-encoding'], undefined)
    assert.equal(api.headers.vary, undefined)
    securityHeaders(api.headers)
    const body = JSON.parse(api.body.toString('utf8'))
    assert.equal(body.me, null)
    assert.ok(Array.isArray(body.ideas))

    const missing = await request('/missing.js', { headers: { 'Accept-Encoding': 'br, gzip' } })
    assert.equal(missing.status, 404)
    assert.equal(missing.headers['content-encoding'], undefined)
    assert.equal(missing.headers['cache-control'], 'no-store')
    assert.equal(missing.headers['content-type'], 'application/json; charset=utf-8')
    assert.ok(JSON.parse(missing.body.toString('utf8')).error)
  })
})
