import test from 'node:test'
import assert from 'node:assert/strict'
import { followUps, todoCount } from '../src/todos.ts'

const me = { id: 3, name: '发起人', bio: '', admin: false, email: 'a@example.invalid' }
const other = { id: 4, name: '实现者', bio: '', admin: false }
const idea = { id: 2, title: '测试创意', authorId: 3, draft: false }
const claim = { id: 5, ideaId: 2, userId: 4, status: 'pending', version: 2, createdAt: '2026-12-19T00:00:00.000Z' }
const work = {
  id: 9, ideaId: 2, userId: 4, claimId: 5, status: 'pending', title: '成果', version: '1.0',
  teamWork: false, assignedToMe: false,
}
const state = (extra = {}) => ({
  publicBeta: false, trial: false, me, users: [me, other], ideas: [idea], versions: [], claims: [claim],
  submissions: [work], reviews: [], contributions: [], favorites: [],
  metrics: { users: 2, ideas: 1, submissions: 1, self: 0, independent: 1, vib: 0, weeklyVib: 0, verifiedSeeds: 0 },
  ...extra,
})

test('页头待办徽标与个人页待办同源：作者只收到他人提交、自己的成果不算', () => {
  assert.equal(todoCount(state()), 1)
  assert.equal(todoCount(state({ me: other })), 0)
  assert.equal(todoCount(state({ me: null })), 0)
  assert.deepEqual(followUps(state()).todo.map((w) => w.id), [9])
  assert.deepEqual(followUps(state()).waiting, [])
  assert.equal(followUps(state({ me: other })).waiting.length, 1)
})

test('管理员和获指派核验者收到待办；实现者自己的待验收成果不触发待办', () => {
  const admin = { ...me, id: 1, name: '管理员', admin: true }
  assert.equal(todoCount(state({ me: admin })), 1)
  const reviewer = { ...me, id: 6, name: '核验者' }
  assert.equal(todoCount(state({ me: reviewer })), 0)
  assert.equal(todoCount(state({ me: reviewer, submissions: [{ ...work, assignedToMe: true }] })), 1)
  assert.equal(todoCount(state({ me: admin, submissions: [{ ...work, userId: admin.id }] })), 0)
  assert.equal(todoCount(state({ me: me, ideas: [{ ...idea, draft: true }] })), 0)
})

test('退修只提醒该认领最新一条 changes；草稿不触发，等待他人不算待我处理', () => {
  const older = { ...work, id: 8, status: 'changes', version: '0.9' }
  const newer = { ...work, id: 10, status: 'changes', version: '1.0' }
  const s = state({
    me: other,
    ideas: [idea, { ...idea, id: 7, draft: true }],
    claims: [{ ...claim, userId: 4, status: 'changes' }],
    submissions: [newer, older],
  })
  assert.equal(todoCount(s), 1)
  assert.deepEqual(followUps(s).todo.map((w) => w.id), [10])
  assert.equal(todoCount(state({ submissions: [{ ...work, status: 'pending' }] })), 1)
  assert.equal(followUps(state({ submissions: [{ ...work, status: 'approved' }] })).todo.length, 0)
})
