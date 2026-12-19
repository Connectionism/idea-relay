import { createHash, randomUUID } from 'node:crypto'
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { resolve, dirname, extname } from 'node:path'
import { get, all, run, log, now } from './db.mjs'
import { check, allowed, id, str, ApiError } from './validate.mjs'
import { throttle, requestSource, sessionDigest, viewer } from './auth.mjs'
import { ANTI_ABUSE_ON, standingOf, recordRisk } from './policy.mjs'

export const MAX_UPLOAD_BYTES = 20 * 1024 * 1024
const MAX_PENDING = 50

export function uploadRoot() {
  return resolve(process.env.UPLOAD_DIR || resolve(process.cwd(), 'data/uploads'))
}

const KINDS = {
  png: { mime: 'image/png', exts: ['.png'], max: 5 * 1024 * 1024 },
  jpeg: { mime: 'image/jpeg', exts: ['.jpg', '.jpeg'], max: 5 * 1024 * 1024 },
  webp: { mime: 'image/webp', exts: ['.webp'], max: 5 * 1024 * 1024 },
  pdf: { mime: 'application/pdf', exts: ['.pdf'], max: 10 * 1024 * 1024 },
  text: { mime: 'text/plain', exts: ['.txt', '.md'], max: 1024 * 1024 },
  zip: { mime: 'application/zip', exts: ['.zip'], max: 20 * 1024 * 1024 },
}

function cleanName(value) {
  let name = String(value || '').normalize('NFC')
  name = (name.split(/[\\/]/).pop() || '').replace(/[\x00-\x1f\x7f"<>:|?*]/g, '').trim()
  check(name && name.length <= 120, '文件名不正确或过长，最多 120 个字符')
  return name
}

export function inspectZip(buf) {
  let eocd = -1
  for (let i = buf.length - 22; i >= Math.max(0, buf.length - 65557); i--) {
    if (buf.readUInt32LE(i) === 0x06054b50) {
      eocd = i
      break
    }
  }
  check(eocd >= 0, 'ZIP 文件结构损坏')
  const count = buf.readUInt16LE(eocd + 10)
  const cdSize = buf.readUInt32LE(eocd + 12)
  const cdOffset = buf.readUInt32LE(eocd + 16)
  check(count > 0 && count <= 2000, 'ZIP 文件条目数量异常')
  check(cdOffset + cdSize <= buf.length, 'ZIP 文件目录越界')
  let p = cdOffset
  let total = 0
  const files = []
  for (let i = 0; i < count; i++) {
    check(p + 46 <= buf.length && buf.readUInt32LE(p) === 0x02014b50, 'ZIP 目录项损坏')
    const flags = buf.readUInt16LE(p + 8)
    const method = buf.readUInt16LE(p + 10)
    const compressed = buf.readUInt32LE(p + 20)
    const uncompressed = buf.readUInt32LE(p + 24)
    const nameLen = buf.readUInt16LE(p + 28)
    const extraLen = buf.readUInt16LE(p + 30)
    const commentLen = buf.readUInt16LE(p + 32)
    const offset = buf.readUInt32LE(p + 42)
    check(!(flags & 0x1), '不接受加密 ZIP，请上传可公开检查的源码包')
    check(method === 0 || method === 8, 'ZIP 使用了不支持的压缩方式')
    check(p + 46 + nameLen <= buf.length, 'ZIP 文件名越界')
    const raw = buf.subarray(p + 46, p + 46 + nameLen)
    const name = raw.toString(flags & 0x800 ? 'utf8' : 'utf8')
    check(name && !name.includes('\x00') && !name.includes('\\'), 'ZIP 含非法路径')
    check(!name.startsWith('/') && !/^[a-z]:/i.test(name) && !name.split('/').includes('..'), 'ZIP 含路径穿越或绝对路径')
    check(name.length <= 300, 'ZIP 内文件名过长')
    if (!name.endsWith('/')) {
      check(offset + 30 <= buf.length, 'ZIP 本地文件头越界')
      check(Number.isSafeInteger(uncompressed) && uncompressed >= 0, 'ZIP 文件大小异常')
      total += uncompressed
      check(total <= 200 * 1024 * 1024, 'ZIP 解压后总大小超过 200 MB')
      check(uncompressed <= 50 * 1024 * 1024, 'ZIP 内单个文件超过 50 MB')
      check(method === 0 || (compressed > 0 && uncompressed / compressed <= 200), 'ZIP 压缩比异常，疑似压缩炸弹')
      files.push({ name, size: uncompressed })
    }
    p += 46 + nameLen + extraLen + commentLen
  }
  check(files.length > 0, 'ZIP 内没有可用文件')
  return { entries: files.length, totalUncompressed: total, files: files.slice(0, 100) }
}

export function inspectUpload(name, buf) {
  check(Buffer.isBuffer(buf) && buf.length > 0, '文件为空')
  check(buf.length <= MAX_UPLOAD_BYTES, '单个文件不能超过 20 MB', 413)
  const filename = cleanName(name)
  const ext = extname(filename).toLowerCase()
  let kind = null
  if (buf.length >= 8 && buf.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) kind = 'png'
  else if (buf.length >= 3 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) kind = 'jpeg'
  else if (buf.length >= 12 && buf.subarray(0, 4).toString('latin1') === 'RIFF' && buf.subarray(8, 12).toString('latin1') === 'WEBP') kind = 'webp'
  else if (buf.subarray(0, 5).toString('latin1') === '%PDF-') kind = 'pdf'
  else if (buf.length >= 4 && buf[0] === 0x50 && buf[1] === 0x4b && buf[2] === 0x03 && buf[3] === 0x04) kind = 'zip'
  else if ([].includes(ext) || ['.txt', '.md'].includes(ext)) {
    if (!buf.includes(0)) {
      try {
        new TextDecoder('utf-8', { fatal: true }).decode(buf)
        kind = 'text'
      } catch {
        kind = null
      }
    }
  }
  check(kind, '仅支持 PNG、JPG、WebP、PDF、TXT/MD、源码 ZIP，且内容要与扩展名一致')
  const spec = KINDS[kind]
  check(spec.exts.includes(ext) || (kind === 'text' && ['.txt', '.md'].includes(ext)), '文件扩展名与内容类型不一致')
  check(buf.length <= spec.max, `该类型文件不能超过 ${Math.round(spec.max / 1024 / 1024)} MB`, 413)
  let details = {}
  if (kind === 'zip') details = inspectZip(buf)
  return {
    filename,
    ext: spec.exts.includes(ext) ? ext : '.txt',
    mime: spec.mime,
    kind,
    size: buf.length,
    sha256: createHash('sha256').update(buf).digest('hex'),
    details,
  }
}

export function artifactMeta(row) {
  let details = {}
  try {
    details = JSON.parse(row.details || '{}')
  } catch {
    details = {}
  }
  return {
    id: row.id,
    ownerId: row.ownerId,
    scope: row.scope,
    ideaId: row.ideaId,
    version: row.version,
    submissionId: row.submissionId,
    filename: row.filename,
    mime: row.mime,
    size: row.size,
    sha256: row.sha256,
    visibility: row.visibility,
    details,
    createdAt: row.createdAt,
  }
}

export async function uploadArtifact(req, user) {
  check(user, '请登录后再上传', 401)
  throttle('upload:' + user.id, 40)
  check(standingOf(user.id) !== 'frozen', '账号已被冻结，暂时不能上传；可通过个人页申诉', 403)
  const viaAgent = Boolean(req.headers.authorization)
  let name
  try {
    name = decodeURIComponent(String(req.headers['x-file-name'] || ''))
  } catch {
    check(false, '文件名编码不正确')
  }
  const scope = req.headers['x-scope'] === 'idea' ? 'idea' : 'submission'
  const visibility = req.headers['x-visibility'] === 'public' ? 'public' : 'protected'
  const chunks = []
  let size = 0
  for await (const chunk of req) {
    size += chunk.length
    check(size <= MAX_UPLOAD_BYTES, '单个文件不能超过 20 MB', 413)
    chunks.push(chunk)
  }
  const buf = Buffer.concat(chunks)
  const meta = inspectUpload(name, buf)
  const pending = get('SELECT count(*) AS n FROM artifacts WHERE ownerId=? AND ideaId IS NULL', user.id).n
  check(pending < MAX_PENDING, '待使用附件过多，请先发布或提交后再上传', 429)
  const storedName = randomUUID() + meta.ext
  const root = uploadRoot()
  await mkdir(root, { recursive: true })
  const target = resolve(root, storedName)
  check(dirname(target) === root, '附件存储路径异常')
  await writeFile(target, buf, { flag: 'wx' })
  const time = now()
  const artifactId = run(
    `INSERT INTO artifacts(ownerId,scope,filename,storedName,mime,size,sha256,visibility,details,createdAt)
     VALUES(?,?,?,?,?,?,?,?,?,?)`,
    user.id,
    scope,
    meta.filename,
    storedName,
    meta.mime,
    meta.size,
    meta.sha256,
    visibility,
    JSON.stringify(meta.details),
    time,
  )
  log(user.id, '上传附件 #' + artifactId + ' ' + meta.filename + (viaAgent ? '（Agent API）' : ''))
  return artifactMeta(get('SELECT * FROM artifacts WHERE id=?', artifactId))
}

export function bindArtifacts(userId, target, ids) {
  if (ids === undefined || ids === null) return 0
  check(Array.isArray(ids) && ids.length <= 20, '附件数量不正确，最多 20 个')
  let bound = 0
  for (const raw of [...new Set(ids)]) {
    const aid = id(raw)
    const a = get('SELECT * FROM artifacts WHERE id=?', aid)
    check(a, '附件不存在', 404)
    allowed(a.ownerId === userId)
    check(a.scope === target.scope, '附件用途与发布类型不一致')
    if (a.ideaId !== null || a.submissionId !== null) {
      if (a.ideaId === target.ideaId && a.submissionId === (target.submissionId ?? null) && a.version === target.version) continue
      check(false, '该附件已被其他版本使用，请重新上传', 409)
    }
    run(
      'UPDATE artifacts SET ideaId=?,version=?,submissionId=? WHERE id=? AND ownerId=? AND ideaId IS NULL AND submissionId IS NULL',
      target.ideaId,
      target.version,
      target.submissionId ?? null,
      aid,
      userId,
    )
    bound++
  }
  return bound
}

export function canViewArtifact(user, a) {
  const uid = user?.id || 0
  const admin = !!user?.admin
  if (admin) return true
  if (a.ideaId == null) return a.ownerId === uid
  const idea = get('SELECT authorId,hidden,draft FROM ideas WHERE id=?', a.ideaId)
  if (!idea || idea.hidden) return false
  if (idea.draft && idea.authorId !== uid) return false
  if (a.ownerId === uid || idea.authorId === uid) return true
  if (a.scope === 'idea') {
    if (a.visibility === 'public' && !idea.draft) return true
    if (!uid) return false
    return !!get('SELECT 1 FROM idea_access_grants WHERE ideaId=? AND userId=? AND revokedAt IS NULL', a.ideaId, uid)
  }
  const w = get('SELECT hidden,userId,status FROM works WHERE id=?', a.submissionId)
  if (!w || w.hidden) return false
  if (w.userId === uid) return true
  if (uid) {
    if (get('SELECT 1 FROM reviewer_assignments WHERE submissionId=? AND reviewerId=?', a.submissionId, uid)) return true
    if (get('SELECT 1 FROM reviews WHERE submissionId=? AND userId=?', a.submissionId, uid)) return true
  }
  return a.visibility === 'public' && w.status === 'approved'
}

export function visibleArtifacts(user) {
  const uid = user?.id || 0
  const rows = []
  if (uid) rows.push(...all('SELECT * FROM artifacts WHERE ownerId=? AND ideaId IS NULL ORDER BY id DESC', uid).filter((row) => canViewArtifact(user, row)))
  const bound = all('SELECT a.* FROM artifacts a JOIN ideas i ON i.id=a.ideaId WHERE a.ideaId IS NOT NULL ORDER BY a.id DESC')
  for (const row of bound) if (canViewArtifact(user, row)) rows.push(row)
  return rows.map(artifactMeta)
}

export function visibleGrants(user) {
  const uid = user?.id || 0
  if (!uid) return []
  const rows = user.admin
    ? all('SELECT ideaId,userId,grantedBy,grantedAt FROM idea_access_grants WHERE revokedAt IS NULL')
    : all(
        `SELECT g.ideaId,g.userId,g.grantedBy,g.grantedAt FROM idea_access_grants g JOIN ideas i ON i.id=g.ideaId
         WHERE g.revokedAt IS NULL AND (g.userId=? OR i.authorId=?)`,
        uid,
        uid,
      )
  return rows
}

export async function serveArtifact(req, res, rawId) {
  const aid = id(Number(rawId))
  const user = viewer(sessionDigest(req))
  const row = get('SELECT * FROM artifacts WHERE id=?', aid)
  if (!row || !canViewArtifact(user, row)) throw new ApiError('附件不存在或不可见', 404)
  const root = uploadRoot()
  const target = resolve(root, row.storedName)
  if (dirname(target) !== root || !/^[0-9a-f-]{36}\.[a-z0-9]+$/i.test(row.storedName)) throw new ApiError('附件存储路径异常', 500)
  let bytes
  try {
    bytes = await readFile(target)
  } catch {
    throw new ApiError('附件文件缺失，请联系运营', 404)
  }
  const ascii = encodeURIComponent(row.filename).replace(/'/g, '%27').replace(/\(/g, '%28').replace(/\)/g, '%29')
  res.setHeader('Content-Type', row.mime)
  res.setHeader('Content-Length', bytes.length)
  res.setHeader('Cache-Control', 'private, no-store')
  res.setHeader('X-Content-Type-Options', 'nosniff')
  res.setHeader('Content-Disposition', (row.mime.startsWith('image/') ? 'inline' : 'attachment') + `; filename="relay-file"; filename*=UTF-8''${ascii}`)
  res.end(req.method === 'HEAD' ? undefined : bytes)
}
