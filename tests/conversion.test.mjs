import test from 'node:test'
import assert from 'node:assert/strict'
import { conversion } from '../src/conversion.ts'

const now = Date.parse('2026-12-19T10:00:00Z')
const before = (days) => new Date(now - days * 86_400_000).toISOString()
const idea = (id, age = 1) => ({ id, createdAt: before(age), draft: false })
const claim = (id, status, ideaId = 1) => ({ id, ideaId, status })
const work = (id, claimId, status, parentId = null) => ({
  id,
  ideaId: 1,
  claimId,
  status,
  parentId,
  createdAt: before(1),
})

test('样本为空时不显示零转化，草稿及不可见创意都不计入', () => {
  const stats = conversion(
    {
      ideas: [{ ...idea(1, 8), draft: true }],
      claims: [claim(1, 'approved')],
      submissions: [work(1, 1, 'approved'), { ...work(2, 2, 'pending'), ideaId: 3 }],
    },
    now,
  )
  for (const key of ['claim', 'submit', 'pass', 'reuse']) {
    assert.deepEqual(stats[key], { count: 0, total: 0, value: null })
  }
  assert.deepEqual(stats.unclaimed, [])
  assert.deepEqual(stats.pending, [])
})

test('多人认领只覆盖一个创意，取消不算有效认领，退修重交按一次认领和两次验收计算', () => {
  const stats = conversion(
    {
      ideas: [idea(1), idea(2)],
      claims: [claim(1, 'approved'), claim(2, 'cancelled', 2), claim(3, 'pending'), claim(4, 'building')],
      submissions: [work(1, 1, 'changes'), work(2, 1, 'approved'), work(3, 3, 'pending')],
    },
    now,
  )
  assert.deepEqual(stats.claim, { count: 1, total: 2, value: 0.5 })
  assert.deepEqual(stats.submit, { count: 2, total: 3, value: 2 / 3 })
  assert.deepEqual(stats.pass, { count: 1, total: 2, value: 0.5 })
  assert.deepEqual(stats.reuse, { count: 0, total: 1, value: 0 })
  assert.deepEqual(
    stats.pending.map((w) => w.id),
    [3],
  )
})

test('按已通过的来源成果去重，排除草稿及尚未通过的衍生成果', () => {
  const stats = conversion(
    {
      ideas: [
        idea(1),
        { ...idea(2), parentSubmissionId: 1 },
        { ...idea(3), draft: true, parentSubmissionId: 2 },
        { ...idea(4), parentSubmissionId: 4 },
      ],
      claims: [claim(1, 'approved'), claim(2, 'approved'), claim(3, 'pending'), claim(4, 'approved')],
      submissions: [
        work(1, 1, 'approved'),
        work(2, 2, 'approved', 1),
        work(3, 3, 'pending', 2),
        work(4, 4, 'approved'),
      ],
    },
    now,
  )
  assert.deepEqual(stats.reuse, { count: 2, total: 3, value: 2 / 3 })
})

test('满七天未被认领的创意与待验收成果均按等待最久优先，保留原始顺序', () => {
  const snapshot = {
    ideas: [idea(1, 20), idea(2, 7), idea(3, 8), idea(4, 6.9999)],
    claims: [claim(1, 'pending'), claim(2, 'cancelled', 2), claim(3, 'pending')],
    submissions: [work(1, 1, 'pending'), { ...work(2, 3, 'pending'), createdAt: before(3) }],
  }
  const stats = conversion(snapshot, now)
  assert.deepEqual(
    stats.unclaimed.map((i) => i.id),
    [3, 2],
  )
  assert.deepEqual(
    stats.pending.map((w) => w.id),
    [2, 1],
  )
  assert.deepEqual(
    snapshot.submissions.map((w) => w.id),
    [1, 2],
  )
})
