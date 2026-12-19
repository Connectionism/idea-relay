import type { State } from './types'

type Snapshot = Pick<State, 'ideas' | 'claims' | 'submissions'>
const day = 86_400_000

function ratio(count: number, total: number) {
  return { count, total, value: total ? count / total : null }
}

export function conversion(state: Snapshot, now = Date.now()) {
  const ideas = state.ideas.filter((i) => !i.draft)
  const visible = new Set(ideas.map((i) => i.id))
  const active = state.claims.filter((c) => visible.has(c.ideaId) && c.status !== 'cancelled')
  const claimed = new Set(active.map((c) => c.ideaId))
  const works = state.submissions.filter((w) => visible.has(w.ideaId))
  const delivered = new Set(works.map((w) => w.claimId))
  const reviewed = works.filter((w) => w.status !== 'pending')
  const approved = reviewed.filter((w) => w.status === 'approved')

  // Count the source once even if multiple descendants reference it through both paths.
  const reused = new Set([...ideas.map((i) => i.parentSubmissionId), ...approved.map((w) => w.parentId)])
  const oldestFirst = (a: { createdAt: string }, b: { createdAt: string }) =>
    Date.parse(a.createdAt) - Date.parse(b.createdAt)
  return {
    claim: ratio(claimed.size, ideas.length),
    submit: ratio(active.filter((c) => delivered.has(c.id)).length, active.length),
    pass: ratio(approved.length, reviewed.length),
    reuse: ratio(approved.filter((w) => reused.has(w.id)).length, approved.length),
    pending: works.filter((w) => w.status === 'pending').sort(oldestFirst),
    unclaimed: ideas
      .filter((i) => !claimed.has(i.id) && now - Date.parse(i.createdAt) >= 7 * day)
      .sort(oldestFirst),
  }
}
