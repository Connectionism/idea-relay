// Monday 00:00 Asia/Shanghai. Stored timestamps are UTC ISO strings.
export function weekStart(now = Date.now()) {
  const offset = 8 * 3600000
  const day = new Date(now + offset)
  day.setUTCHours(0, 0, 0, 0)
  day.setUTCDate(day.getUTCDate() - (day.getUTCDay() + 6) % 7)
  return new Date(day.getTime() - offset).toISOString()
}

export function rebuildMetrics(rows, now = Date.now()) {
  const start = weekStart(now)
  const end = new Date(now).toISOString()
  const seeds = new Set()
  const cumulative = new Set()
  const weekly = new Set()
  for (const { ideaId, userId, approvedAt } of rows) {
    if (!approvedAt || approvedAt > end) continue
    const key = ideaId + '/' + userId
    seeds.add(ideaId)
    cumulative.add(key)
    if (approvedAt >= start) weekly.add(key)
  }
  return { vib: cumulative.size, weeklyVib: weekly.size, verifiedSeeds: seeds.size }
}

// 003's view checks the implementer only. The reviewer must also be independent.
export const rebuildQuery = `SELECT v.ideaId,v.userId,r.createdAt AS approvedAt
  FROM verified_rebuilds v JOIN works w ON w.ideaId=v.ideaId AND w.userId=v.userId
  JOIN ideas i ON i.id=w.ideaId JOIN reviews r ON r.submissionId=w.id
  JOIN users reviewer ON reviewer.id=r.userId
  WHERE w.hidden=0 AND r.result='approved' AND r.capacity IN ('assigned','admin')
    AND r.userId<>w.userId AND r.userId<>i.authorId AND reviewer.disabled=0 AND reviewer.sandbox=0
    AND NOT EXISTS(SELECT 1 FROM users impl WHERE impl.id=w.userId AND impl.sandbox=1)
    AND NOT EXISTS(SELECT 1 FROM metric_exclusions e WHERE e.userId=r.userId)
    AND (r.capacity<>'admin' OR NOT EXISTS(SELECT 1 FROM claims c WHERE c.ideaId=w.ideaId
      AND c.userId=r.userId AND c.status<>'cancelled' AND c.createdAt<=r.createdAt))
    AND NOT EXISTS(SELECT 1 FROM works other WHERE other.ideaId=w.ideaId AND other.userId=r.userId
      AND other.createdAt<=r.createdAt)`
