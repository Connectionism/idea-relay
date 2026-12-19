import test from 'node:test'
import assert from 'node:assert/strict'
import { activity, stages } from '../src/discovery.ts'
test('并行分支可同时进入接力、待验收和已验收筛选，取消认领释放创意', () => {
  assert.equal(stages.verified, '已验收')
  const data = activity({
    ideas: [{ id: 1 }, { id: 2 }],
    claims: [
      { ideaId: 1, status: 'changes' },
      { ideaId: 1, status: 'approved' },
      { ideaId: 1, status: 'pending' },
      { ideaId: 2, status: 'cancelled' },
    ],
    submissions: [
      { ideaId: 1, status: 'approved' },
      { ideaId: 1, status: 'pending' },
      { ideaId: 2, status: 'changes' },
    ],
  })
  assert.deepEqual(data.get(1), { claims: 3, works: 2, stages: new Set(['building', 'verified', 'review']) })
  assert.deepEqual(data.get(2), { claims: 0, works: 1, stages: new Set(['open']) })
})
