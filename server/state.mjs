import { rebuildMetrics, rebuildQuery } from './vib.mjs'
import { all, get } from './db.mjs'
import { allowed } from './validate.mjs'
import { visibleArtifacts, visibleGrants, artifactMeta } from './artifacts.mjs'
import { ANTI_ABUSE_ON } from './policy.mjs'

function unpack({ payload, ...meta }) {
  return { ...JSON.parse(payload), ...meta }
}
function idea(row) {
  return { ...unpack(row), draft: !!row.draft, featured: !!row.featured }
}
function users(extra = '') {
  return all('SELECT id,name,bio,admin,sandbox' + extra + ' FROM users ORDER BY id DESC').map((u) => ({
    ...u,
    admin: !!u.admin,
    sandbox: !!u.sandbox,
  }))
}
function jsonArray(value) {
  try {
    const parsed = JSON.parse(value || '[]')
    return Array.isArray(parsed) ? parsed : []
  } catch {
    return []
  }
}

// Legacy submissions (no visibility field) remain public. New protected submissions are only
// unredacted for the implementer, idea author, assigned/current reviewer and operators.
function canReadSubmission(user, w, ideaAuthorId) {
  if (user.admin || w.userId === user.id || ideaAuthorId === user.id) return true
  if ((w.visibility || 'public') !== 'protected') return true
  if (!user.id) return false
  if (get('SELECT 1 FROM reviewer_assignments WHERE submissionId=? AND reviewerId=?', w.id, user.id)) return true
  if (get('SELECT 1 FROM reviews WHERE submissionId=? AND userId=?', w.id, user.id)) return true
  return false
}

export function state(me) {
  const uid = me?.id || 0
  const viewer = { id: uid, admin: !!me?.admin }
  const members = users()
  const ideas = all(
    `SELECT id,authorId,createdAt,updatedAt,version,draft,CASE WHEN featuredUntil > strftime('%Y-%m-%dT%H:%M:%fZ','now') THEN 1 ELSE 0 END AS featured,parentId,parentSubmissionId,payload
    FROM ideas WHERE hidden=0 AND (draft=0 OR authorId=?) ORDER BY updatedAt DESC,id DESC`,
    uid,
  ).map(idea)
  const versions =
    all(`SELECT i.id,i.authorId,i.createdAt,v.updatedAt,v.version,i.draft,CASE WHEN i.featuredUntil > strftime('%Y-%m-%dT%H:%M:%fZ','now') THEN 1 ELSE 0 END AS featured,i.parentId,i.parentSubmissionId,v.payload
    FROM versions v JOIN ideas i ON v.ideaId=i.id WHERE i.hidden=0 ORDER BY v.version DESC`).map(idea)
  const claims = all(
    'SELECT c.* FROM claims c JOIN ideas i ON i.id=c.ideaId WHERE i.hidden=0 ORDER BY c.id DESC',
  ).map((c) => ({ ...c, viaAgent: !!c.viaAgent }))
  const authors = new Map(ideas.map((i) => [i.id, i.authorId]))
  const access = new Map()
  const submissions = all(`SELECT w.id,w.claimId,w.userId,w.ideaId,w.status,w.createdAt,w.parentId,w.payload
    FROM works w JOIN ideas i ON i.id=w.ideaId WHERE i.hidden=0 AND w.hidden=0 ORDER BY w.id DESC`).map((row) => {
    const full = unpack(row)
    const readable = canReadSubmission(viewer, full, authors.get(full.ideaId))
    access.set(full.id, readable)
    if (readable) return { ...full, restricted: false }
    return {
      id: full.id,
      claimId: full.claimId,
      userId: full.userId,
      ideaId: full.ideaId,
      status: full.status,
      createdAt: full.createdAt,
      parentId: full.parentId,
      title: full.title,
      version: full.version,
      license: full.license,
      visibility: 'protected',
      restricted: true,
    }
  })
  const team = new Set(all("SELECT userId FROM metric_exclusions WHERE kind='team'").map((r) => r.userId))
  for (const row of ideas) {
    row.protectedArtifactCount = get(
      "SELECT count(*) AS n FROM artifacts WHERE ideaId=? AND submissionId IS NULL AND visibility='protected'",
      row.id,
    ).n
  }
  for (const row of [...ideas, ...versions]) row.teamWork = team.has(row.authorId)
  for (const row of submissions) row.teamWork = team.has(row.userId)
  const assigned = new Set(
    uid
      ? all('SELECT submissionId FROM eligible_assignments WHERE reviewerId=?', uid).map((r) => r.submissionId)
      : [],
  )
  for (const work of submissions) work.assignedToMe = assigned.has(work.id)
  const reviews = all(`SELECT r.* FROM reviews r JOIN works w ON r.submissionId=w.id JOIN ideas i ON i.id=w.ideaId
    WHERE i.hidden=0 AND w.hidden=0 ORDER BY r.id DESC`)
    .filter((r) => access.get(r.submissionId) !== false)
    .map((r) => ({ ...r, findings: jsonArray(r.findings), environment: r.environment || '' }))
  const contributions =
    all(`SELECT c.* FROM contributions c JOIN ideas i ON i.id=c.ideaId LEFT JOIN submissions s ON c.submissionId=s.id
    WHERE i.hidden=0 AND coalesce(s.hidden,0)=0 ORDER BY c.id DESC`)
  const favorites = all(
    'SELECT ideaId FROM favorites f JOIN ideas i ON i.id=f.ideaId WHERE userId=? AND i.hidden=0',
    uid,
  ).map((f) => f.ideaId)
  const comments = all(`SELECT c.id,c.ideaId,c.userId,c.body,c.createdAt FROM comments c
    JOIN ideas i ON i.id=c.ideaId WHERE c.hidden=0 AND i.hidden=0 AND i.draft=0 ORDER BY c.id`).map((c) => ({
    ...c,
    own: c.userId === uid,
  }))
  const notifications = uid
    ? all('SELECT id,body,link,createdAt,readAt FROM notifications WHERE userId=? ORDER BY id DESC LIMIT 100', uid)
    : []
  const reviewRequests = all(`SELECT r.submissionId FROM review_requests r
    JOIN works w ON w.id=r.submissionId JOIN ideas i ON i.id=w.ideaId
    WHERE w.status='pending' AND w.hidden=0 AND i.hidden=0 ORDER BY r.submissionId`).map((r) => r.submissionId)
  const verified = rebuildMetrics(all(rebuildQuery))
  const sandbox = new Map(members.map((u) => [u.id, u.sandbox]))
  const visibleIdeas = ideas.filter((i) => !i.draft)
  const officialIdeas = visibleIdeas.filter((i) => !sandbox.get(i.authorId))
  const officialSubs = submissions.filter((w) => !sandbox.get(w.userId) && !sandbox.get(authors.get(w.ideaId)))
  const independent = officialSubs.filter((w) => w.userId !== authors.get(w.ideaId))
  const metrics = {
    users: members.filter((u) => !u.sandbox).length,
    ideas: officialIdeas.length,
    submissions: officialSubs.length,
    self: officialSubs.length - independent.length,
    independent: independent.length,
    ...verified,
  }
  const artifacts = visibleArtifacts(viewer)
  const grants = visibleGrants(viewer)
  const claimUpdates = uid
    ? viewer.admin
      ? all('SELECT id,claimId,userId,note,viaAgent,createdAt FROM claim_updates ORDER BY id DESC LIMIT 500')
      : all(
          `SELECT u.id,u.claimId,u.userId,u.note,u.viaAgent,u.createdAt FROM claim_updates u
           JOIN claims c ON c.id=u.claimId JOIN ideas i ON i.id=c.ideaId
           WHERE i.hidden=0 AND (u.userId=? OR i.authorId=?) ORDER BY u.id DESC LIMIT 300`,
          uid,
          uid,
        )
    : []
  for (const row of claimUpdates) row.viaAgent = !!row.viaAgent
  const agentTokens = uid
    ? all('SELECT id,userId,label,scopes,createdAt,lastUsedAt,revokedAt FROM agent_tokens WHERE userId=? ORDER BY id DESC', uid).map(
        (t) => ({ ...t, scopes: t.scopes ? t.scopes.split(',') : [] }),
      )
    : []
  const myAppeals = uid
    ? all('SELECT id,reason,status,createdAt,resolvedAt,resolution FROM appeals WHERE userId=? ORDER BY id DESC LIMIT 10', uid)
    : []
  const myBreachCount = uid ? get('SELECT count(*) AS n FROM claim_breaches WHERE userId=?', uid).n : 0
  return {
    publicBeta: !!process.env.RELAY_PUBLIC_HOST,
    trial: process.env.RELAY_TRIAL === '1',
    antiAbuse: ANTI_ABUSE_ON,
    me,
    users: members,
    ideas,
    versions,
    claims,
    submissions,
    reviews,
    contributions,
    favorites,
    comments,
    notifications,
    reviewRequests,
    artifacts,
    grants,
    claimUpdates,
    agentTokens,
    myAppeals,
    myBreachCount,
    metrics,
  }
}
export function adminData(me) {
  allowed(me?.admin)
  return {
    users: users(',disabled,standing').map((u) => ({ ...u, disabled: !!u.disabled, standing: u.standing || 'new' })),
    ideas: all(
      "SELECT id,json_extract(payload,'$.title') title,hidden,CASE WHEN featuredUntil > strftime('%Y-%m-%dT%H:%M:%fZ','now') THEN 1 ELSE 0 END AS featured FROM ideas WHERE draft=0 ORDER BY id DESC",
    ).map((i) => ({ ...i, hidden: !!i.hidden, featured: !!i.featured })),
    submissions: all(
      `SELECT w.id,json_extract(w.payload,'$.title') title,w.hidden,w.ideaId,w.userId,w.createdAt,
       (SELECT count(*) FROM artifacts a WHERE a.submissionId=w.id) artifactCount
       FROM works w ORDER BY w.id DESC`,
    ).map((s) => ({ ...s, hidden: !!s.hidden })),
    reports: all(`SELECT r.id,r.userId,CASE WHEN ideaId IS NULL THEN 'submission' ELSE 'idea' END kind,
      coalesce(ideaId,submissionId) targetId,reason,category,closed FROM reports r ORDER BY r.closed,r.id DESC`).map((r) => ({
      ...r,
      closed: !!r.closed,
      category: r.category || '其他',
    })),
    artifacts: all('SELECT * FROM artifacts ORDER BY id DESC LIMIT 500').map(artifactMeta),
    riskEvents: all(
      `SELECT r.id,r.userId,u.name userName,r.type,r.detail,r.sourceKey,r.userAgent,r.createdAt
       FROM risk_events r LEFT JOIN users u ON u.id=r.userId ORDER BY r.id DESC LIMIT 200`,
    ),
    appeals: all(
      `SELECT a.id,a.userId,u.name userName,u.standing,a.reason,a.status,a.createdAt,a.resolvedAt,a.resolution
       FROM appeals a JOIN users u ON u.id=a.userId ORDER BY a.id DESC LIMIT 200`,
    ),
    agentTokens: all(
      `SELECT t.id,t.userId,u.name userName,t.label,t.scopes,t.createdAt,t.lastUsedAt,t.revokedAt
       FROM agent_tokens t JOIN users u ON u.id=t.userId ORDER BY t.id DESC LIMIT 100`,
    ),
    logs: all('SELECT id,coalesce(userId,0) userId,action,createdAt FROM logs ORDER BY id DESC LIMIT 500'),
  }
}
