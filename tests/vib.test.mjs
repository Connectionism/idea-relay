import test from 'node:test'
import assert from 'node:assert/strict'
import { rebuildMetrics, weekStart } from '../server/vib.mjs'

test('北京时间周一归零，累计按项目去重，未来记录不计本周', () => {
  const now = Date.parse('2026-12-20T16:00:00.000Z')
  assert.equal(weekStart(now - 1), '2026-12-13T16:00:00.000Z')
  assert.equal(weekStart(now), new Date(now).toISOString())
  const rows = [-1, 0, 1].map((ms, i) => ({
    approvedAt: new Date(now + ms).toISOString(), ideaId: i ? 2 : 1, userId: i + 1,
  }))
  assert.deepEqual(rebuildMetrics(rows, now), { weeklyVib: 1, vib: 2, verifiedSeeds: 2 })
  const repeat = { ...rows[0], approvedAt: rows[1].approvedAt }
  assert.deepEqual(rebuildMetrics([rows[0], repeat, repeat], now), { weeklyVib: 1, vib: 1, verifiedSeeds: 1 })
})
