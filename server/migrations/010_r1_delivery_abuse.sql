-- R1: delivery artifacts, protected access, claim commitments, automation and abuse controls.
ALTER TABLE users ADD COLUMN standing TEXT NOT NULL DEFAULT 'new'
  CHECK(standing IN ('new','trusted','restricted','frozen'));
ALTER TABLE claims ADD COLUMN plan TEXT NOT NULL DEFAULT '';
ALTER TABLE claims ADD COLUMN etaDays INTEGER;
ALTER TABLE claims ADD COLUMN testPlan TEXT NOT NULL DEFAULT '';
ALTER TABLE claims ADD COLUMN lastCheckinAt TEXT;
ALTER TABLE claims ADD COLUMN checkinCount INTEGER NOT NULL DEFAULT 0;
ALTER TABLE claims ADD COLUMN releaseReason TEXT;
ALTER TABLE claims ADD COLUMN viaAgent INTEGER NOT NULL DEFAULT 0;
ALTER TABLE claims ADD COLUMN agentLabel TEXT NOT NULL DEFAULT '';
ALTER TABLE reviews ADD COLUMN findings TEXT NOT NULL DEFAULT '[]';
ALTER TABLE reviews ADD COLUMN environment TEXT NOT NULL DEFAULT '';
ALTER TABLE reports ADD COLUMN category TEXT NOT NULL DEFAULT '其他';

CREATE TABLE artifacts (
  id INTEGER PRIMARY KEY,
  ownerId INTEGER NOT NULL REFERENCES users,
  scope TEXT NOT NULL CHECK(scope IN ('idea','submission')),
  ideaId INTEGER REFERENCES ideas,
  version INTEGER,
  submissionId INTEGER REFERENCES submissions,
  filename TEXT NOT NULL,
  storedName TEXT NOT NULL UNIQUE,
  mime TEXT NOT NULL,
  size INTEGER NOT NULL CHECK(size > 0),
  sha256 TEXT NOT NULL,
  visibility TEXT NOT NULL DEFAULT 'protected' CHECK(visibility IN ('public','protected')),
  details TEXT NOT NULL DEFAULT '{}' CHECK(json_valid(details)),
  createdAt TEXT NOT NULL,
  CHECK (
    (ideaId IS NULL AND version IS NULL AND submissionId IS NULL) OR
    (scope = 'idea' AND ideaId IS NOT NULL AND version IS NOT NULL AND submissionId IS NULL) OR
    (scope = 'submission' AND ideaId IS NOT NULL AND version IS NOT NULL AND submissionId IS NOT NULL)
  )
) STRICT;
CREATE INDEX artifactsByIdea ON artifacts(ideaId);
CREATE INDEX artifactsBySubmission ON artifacts(submissionId);
CREATE INDEX artifactsByOwner ON artifacts(ownerId);
CREATE TRIGGER artifactsImmutable AFTER UPDATE ON artifacts
  WHEN OLD.ideaId IS NOT NULL OR OLD.submissionId IS NOT NULL
  BEGIN SELECT RAISE(ABORT, 'immutable'); END;

CREATE TABLE idea_access_grants (
  ideaId INTEGER NOT NULL REFERENCES ideas,
  userId INTEGER NOT NULL REFERENCES users,
  grantedBy INTEGER NOT NULL REFERENCES users,
  grantedAt TEXT NOT NULL,
  revokedAt TEXT,
  PRIMARY KEY (ideaId, userId)
) STRICT;

CREATE TABLE claim_updates (
  id INTEGER PRIMARY KEY,
  claimId INTEGER NOT NULL REFERENCES claims,
  userId INTEGER NOT NULL REFERENCES users,
  note TEXT NOT NULL,
  viaAgent INTEGER NOT NULL DEFAULT 0,
  createdAt TEXT NOT NULL
) STRICT;
CREATE INDEX claimUpdatesByClaim ON claim_updates(claimId);

CREATE TABLE claim_breaches (
  id INTEGER PRIMARY KEY,
  userId INTEGER NOT NULL REFERENCES users,
  claimId INTEGER NOT NULL REFERENCES claims,
  reason TEXT NOT NULL,
  createdAt TEXT NOT NULL
) STRICT;
CREATE INDEX breachesByUser ON claim_breaches(userId);

CREATE TABLE risk_events (
  id INTEGER PRIMARY KEY,
  userId INTEGER REFERENCES users,
  type TEXT NOT NULL,
  detail TEXT NOT NULL,
  sourceKey TEXT NOT NULL DEFAULT '',
  userAgent TEXT NOT NULL DEFAULT '',
  createdAt TEXT NOT NULL
) STRICT;
CREATE INDEX riskEventsByTime ON risk_events(createdAt);

CREATE TABLE appeals (
  id INTEGER PRIMARY KEY,
  userId INTEGER NOT NULL REFERENCES users,
  reason TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'open' CHECK(status IN ('open','accepted','rejected')),
  createdAt TEXT NOT NULL,
  resolvedAt TEXT,
  resolvedBy INTEGER REFERENCES users,
  resolution TEXT NOT NULL DEFAULT ''
) STRICT;

CREATE TABLE agent_tokens (
  id INTEGER PRIMARY KEY,
  userId INTEGER NOT NULL REFERENCES users,
  label TEXT NOT NULL,
  scopes TEXT NOT NULL DEFAULT 'publish,claim,checkin',
  tokenHash TEXT NOT NULL UNIQUE,
  createdAt TEXT NOT NULL,
  lastUsedAt TEXT,
  revokedAt TEXT
) STRICT;
CREATE INDEX agentTokensByUser ON agent_tokens(userId);
