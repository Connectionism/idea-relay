-- Existing reviews remain attributed without guessing a historical role.
ALTER TABLE reviews ADD COLUMN capacity TEXT NOT NULL DEFAULT 'legacy'
  CHECK (capacity IN ('legacy','author','admin','assigned'));
CREATE TABLE reviewer_assignments (
  submissionId INTEGER PRIMARY KEY REFERENCES submissions,
  reviewerId INTEGER NOT NULL REFERENCES users,
  assignedAt TEXT NOT NULL
) STRICT;
CREATE INDEX reviewerQueue ON reviewer_assignments(reviewerId);
CREATE TABLE metric_exclusions (
  userId INTEGER PRIMARY KEY REFERENCES users,
  kind TEXT NOT NULL CHECK(kind IN ('team','test')),
  setAt TEXT NOT NULL
) STRICT;
CREATE VIEW eligible_assignments AS
  SELECT a.submissionId, a.reviewerId FROM reviewer_assignments a
  JOIN works w ON w.id=a.submissionId JOIN ideas i ON i.id=w.ideaId
  JOIN users u ON u.id=a.reviewerId
  WHERE w.status='pending' AND w.hidden=0 AND i.hidden=0 AND i.draft=0
    AND u.disabled=0 AND u.admin=0 AND u.id<>w.userId AND u.id<>i.authorId
    AND NOT EXISTS(SELECT 1 FROM metric_exclusions e WHERE e.userId=u.id)
    AND NOT EXISTS(SELECT 1 FROM claims c WHERE c.ideaId=i.id AND c.userId=u.id AND c.status<>'cancelled')
    AND NOT EXISTS(SELECT 1 FROM works h WHERE h.ideaId=i.id AND h.userId=u.id);
CREATE VIEW verified_rebuilds AS
  SELECT DISTINCT w.ideaId,w.userId FROM works w
  JOIN users u ON u.id=w.userId JOIN ideas i ON i.id=w.ideaId
  WHERE w.status='approved' AND w.hidden=0 AND i.hidden=0 AND i.draft=0
    AND w.userId<>i.authorId AND u.admin=0 AND u.disabled=0
    AND NOT EXISTS(SELECT 1 FROM metric_exclusions e WHERE e.userId=w.userId);
