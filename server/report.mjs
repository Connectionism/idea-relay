import { rebuildMetrics, rebuildQuery } from './vib.mjs'
import { DatabaseSync } from 'node:sqlite'
import { fileURLToPath } from 'node:url'
import { conversion } from '../src/conversion.ts'

// Do not import db.mjs here. The report must never create, migrate or update a database.
const file = process.argv[2] || fileURLToPath(new URL('../data/public.sqlite', import.meta.url))
const db = new DatabaseSync(file, { readOnly: true })
const all = (sql) => db.prepare(sql).all()
const count = (sql) => db.prepare(sql).get().n
const rate = ({ count, total, value }) =>
  value === null ? '暂无样本' : (100 * value).toFixed(1) + '% (' + count + '/' + total + ')'

try {
  db.exec('PRAGMA query_only=ON; PRAGMA busy_timeout=3000; BEGIN;')
  const ideas = all('SELECT id,parentSubmissionId,createdAt FROM ideas WHERE draft=0 AND hidden=0')
  const claims = all('SELECT id,status,ideaId FROM claims')
  const submissions = all('SELECT id,ideaId,claimId,status,parentId,createdAt FROM works WHERE hidden=0')
  const stats = conversion({ ideas, claims, submissions })
  const upgraded = count(
    "SELECT count(*) n FROM sqlite_master WHERE type='view' AND name='verified_rebuilds'",
  )
  const verified = upgraded ? rebuildMetrics(all(rebuildQuery)) : null
  const vib = verified?.vib ?? '待升级'
  const summary = {
    公开创意数: ideas.length,
    认领率: rate(stats.claim),
    提交率: rate(stats.submit),
    验收通过率: rate(stats.pass),
    成果复用率: rate(stats.reuse),
    待验收成果: stats.pending.length,
    其中作者自做: count(`SELECT count(*) n FROM works w JOIN ideas i ON w.ideaId=i.id
      WHERE i.draft=0 AND i.hidden=0 AND w.hidden=0 AND w.status='pending' AND w.userId=i.authorId`),
    已指派核验: upgraded ? count('SELECT count(*) n FROM eligible_assignments') : 0,
    满七天未认领: stats.unclaimed.length,
    未结举报: count('SELECT count(*) n FROM reports WHERE closed=0'),
    按账号去重的VIB: vib,
    本周VIB: verified?.weeklyVib ?? '待升级',
    核验覆盖创意数: verified?.verifiedSeeds ?? '待升级',
  }
  db.exec('COMMIT')
  if (process.argv.includes('--json')) console.log(JSON.stringify(summary))
  else {
    console.log('灵感接力 · 体验数据快照    ' + new Date().toLocaleString('zh-CN'))
    for (const [label, value] of Object.entries(summary)) console.log(label + '    ' + value)
    console.log('仅供本机检查。体验数据不能用于证明社区或商业验证达标。')
  }
} finally {
  db.close()
}
