import type { Idea, State, Submission } from './types'

export interface FollowUps {
  todo: Submission[]
  waiting: Submission[]
  authored: Map<number, Idea>
}

// Shared by the profile page and the header badge so both always agree on
// what counts as "my turn". The server returns submissions newest first.
export function followUps(s: State): FollowUps {
  const me = s.me
  if (!me) return { todo: [], waiting: [], authored: new Map() }
  const authored = new Map(s.ideas.filter((i) => !i.draft && i.authorId === me.id).map((i) => [i.id, i]))
  const changes = new Set(
    s.claims.filter((c) => c.userId === me.id && c.status === 'changes').map((c) => c.id),
  )
  const todo = s.submissions
    .filter((w) => {
      if (w.status === 'pending')
        return w.userId !== me.id && (me.admin || w.assignedToMe || authored.has(w.ideaId))
      if (w.status !== 'changes' || !changes.has(w.claimId)) return false
      changes.delete(w.claimId)
      return true
    })
    .reverse()
  const waiting = s.submissions.filter((w) => w.userId === me.id && w.status === 'pending')
  return { todo, waiting, authored }
}

export function todoCount(s: State): number {
  return followUps(s).todo.length
}
