import type { State } from './types'

export const stages = { open: '待认领', building: '接力中', review: '待验收', verified: '已验收' }
export type Stage = keyof typeof stages

// Index once per server snapshot. Different branches of an idea can be at different stages.
export function activity(s: Pick<State, 'ideas' | 'claims' | 'submissions'>) {
  const index = new Map(s.ideas.map((i) => [i.id, { claims: 0, works: 0, stages: new Set<Stage>() }]))
  for (const claim of s.claims) {
    const row = index.get(claim.ideaId)
    if (!row || claim.status === 'cancelled') continue
    row.claims++
    if (['claimed', 'building', 'changes'].includes(claim.status)) row.stages.add('building')
  }
  for (const work of s.submissions) {
    const row = index.get(work.ideaId)
    if (!row) continue
    row.works++
    if (work.status === 'pending') row.stages.add('review')
    if (work.status === 'approved') row.stages.add('verified')
  }
  for (const row of index.values()) if (!row.claims) row.stages.add('open')
  return index
}
