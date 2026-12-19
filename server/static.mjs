import { brotliCompressSync, gzipSync, constants as zlib } from 'node:zlib'
import { readFile, stat } from 'node:fs/promises'
import { extname, resolve } from 'node:path'
import { ApiError, check } from './validate.mjs'

export const mime = {
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.html': 'text/html; charset=utf-8',
  '.htm': 'text/html; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.map': 'application/json; charset=utf-8',
  '.webmanifest': 'application/manifest+json; charset=utf-8',
  '.txt': 'text/plain; charset=utf-8',
  '.xml': 'application/xml; charset=utf-8',
  '.png': 'image/png',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
  '.jpg': 'image/jpeg',
  '.webp': 'image/webp',
  '.woff2': 'font/woff2',
}

const compressible = new Set([
  '.html',
  '.htm',
  '.js',
  '.mjs',
  '.css',
  '.svg',
  '.json',
  '.map',
  '.webmanifest',
  '.txt',
  '.xml',
])

export const COMPRESS_MIN_BYTES = 1024
// 入口 HTML 构建后通常不到 1KB，按 1KB 阈值会让首页永远不压缩；单独给 256B 下限。
export const HTML_COMPRESS_MIN_BYTES = 256
export const CACHE_MAX_BYTES = 32 * 1024 * 1024
export const CACHE_MAX_ENTRIES = 64
export const IMMUTABLE_CACHE = 'public, max-age=31536000, immutable'
export const STATIC_CACHE = 'public, max-age=86400'
export const HTML_CACHE = 'no-cache'

export function negotiateEncoding(header) {
  if (typeof header !== 'string' || !header.trim()) return null
  const accepted = new Map()
  for (const part of header.split(',')) {
    const params = part.trim().split(';')
    const coding = params.shift()?.trim().toLowerCase()
    if (!coding) continue
    let q = 1
    for (const param of params) {
      const eq = param.indexOf('=')
      if (eq === -1) continue
      if (param.slice(0, eq).trim().toLowerCase() !== 'q') continue
      const value = Number(param.slice(eq + 1).trim())
      q = Number.isFinite(value) && value >= 0 && value <= 1 ? value : 0
    }
    accepted.set(coding, Math.max(accepted.get(coding) ?? 0, q))
  }
  if (!accepted.size) return null
  const wildcard = accepted.get('*') ?? 0
  const qualityOf = (name) => (accepted.has(name) ? accepted.get(name) : wildcard)
  const br = qualityOf('br')
  const gzip = accepted.has('gzip') ? accepted.get('gzip') : accepted.has('x-gzip') ? accepted.get('x-gzip') : wildcard
  let encoding = null
  let quality = 0
  if (br > 0) {
    encoding = 'br'
    quality = br
  }
  if (gzip > quality) {
    encoding = 'gzip'
    quality = gzip
  }
  if (!encoding) return null
  const identity = accepted.get('identity')
  if (identity !== undefined && identity > quality) return null
  return encoding
}

export function createCompressionCache({ maxBytes = CACHE_MAX_BYTES, maxEntries = CACHE_MAX_ENTRIES } = {}) {
  const entries = new Map()
  let bytes = 0
  return {
    get size() {
      return entries.size
    },
    get bytes() {
      return bytes
    },
    get(key) {
      const value = entries.get(key)
      if (value === undefined) return undefined
      entries.delete(key)
      entries.set(key, value)
      return value
    },
    set(key, value) {
      if (entries.has(key)) {
        bytes -= entries.get(key).length
        entries.delete(key)
      }
      if (value.length > maxBytes) return value
      entries.set(key, value)
      bytes += value.length
      while (entries.size > maxEntries || bytes > maxBytes) {
        const oldest = entries.keys().next().value
        bytes -= entries.get(oldest).length
        entries.delete(oldest)
      }
      return value
    },
    clear() {
      entries.clear()
      bytes = 0
    },
  }
}

function encode(bytes, encoding) {
  if (encoding === 'br') {
    return brotliCompressSync(bytes, {
      params: {
        [zlib.BROTLI_PARAM_QUALITY]: 5,
        [zlib.BROTLI_PARAM_SIZE_HINT]: bytes.length,
      },
    })
  }
  return gzipSync(bytes, { level: 9 })
}

export function createStaticHandler(distDir, options = {}) {
  if (typeof distDir !== 'string' || !distDir) throw new TypeError('缺少静态资源目录')
  const cache = options.cache ?? createCompressionCache(options)
  const minBytes = options.minBytes ?? COMPRESS_MIN_BYTES
  const htmlMinBytes = options.htmlMinBytes ?? HTML_COMPRESS_MIN_BYTES
  return async function serve(req, res, path) {
    const file = path === '/' ? 'index.html' : path.slice(1)
    const ext = extname(file)
    const type = mime[ext]
    check(type && /^(?:assets\/)?[\w.-]+$/.test(file), '页面不存在', 404)
    const absolute = resolve(distDir, file)
    let bytes, info
    try {
      ;[bytes, info] = await Promise.all([readFile(absolute), stat(absolute)])
    } catch {
      throw new ApiError('未找到页面，请先运行 npm run build', 404)
    }
    if (!info.isFile()) throw new ApiError('未找到页面，请先运行 npm run build', 404)
    const canCompress = compressible.has(ext)
    const threshold = ext === '.html' || ext === '.htm' ? htmlMinBytes : minBytes
    let payload = bytes
    let encoding = null
    if (canCompress && bytes.length >= threshold) {
      const accepted = negotiateEncoding(req.headers['accept-encoding'])
      if (accepted) {
        encoding = accepted
        const key = `${absolute}|${info.mtimeMs}|${info.size}|${encoding}`
        let compressed = cache.get(key)
        if (compressed === undefined) {
          compressed = encode(bytes, encoding)
          cache.set(key, compressed)
        }
        payload = compressed
      }
    }
    res.setHeader('Content-Type', type)
    res.setHeader(
      'Cache-Control',
      file.startsWith('assets/')
        ? IMMUTABLE_CACHE
        : ext === '.html' || ext === '.htm'
          ? HTML_CACHE
          : STATIC_CACHE,
    )
    if (canCompress) res.setHeader('Vary', 'Accept-Encoding')
    if (encoding) res.setHeader('Content-Encoding', encoding)
    res.setHeader('Content-Length', String(payload.length))
    res.end(req.method === 'HEAD' ? undefined : payload)
  }
}
