CREATE TABLE users (
  id INTEGER PRIMARY KEY,
  email TEXT UNIQUE NOT NULL COLLATE NOCASE,
  name TEXT NOT NULL, bio TEXT NOT NULL DEFAULT '',
  hash TEXT NOT NULL, salt TEXT NOT NULL,
  admin INTEGER NOT NULL DEFAULT 0 CHECK(admin IN(0,1)),
  disabled INTEGER NOT NULL DEFAULT 0 CHECK(disabled IN(0,1)),
  createdAt TEXT NOT NULL
) STRICT;
CREATE TABLE sessions (
  digest TEXT PRIMARY KEY,
  userId INTEGER NOT NULL REFERENCES users,
  expires INTEGER NOT NULL
) STRICT;
CREATE INDEX sessionsByUser ON sessions(userId);

-- Each row is the latest revision. A draft only becomes a public version on publish.
CREATE TABLE ideas (
  id INTEGER PRIMARY KEY,
  authorId INTEGER NOT NULL REFERENCES users,
  createdAt TEXT NOT NULL, updatedAt TEXT NOT NULL,
  draft INTEGER NOT NULL CHECK(draft IN(0,1)),
  hidden INTEGER NOT NULL DEFAULT 0 CHECK(hidden IN(0,1)),
  featured INTEGER NOT NULL DEFAULT 0 CHECK(featured IN(0,1)),
  version INTEGER NOT NULL CHECK(version>0),
  parentId INTEGER REFERENCES ideas,
  parentSubmissionId INTEGER REFERENCES submissions,
  payload TEXT NOT NULL CHECK(json_valid(payload)),
  CHECK(parentSubmissionId IS NULL OR parentId IS NOT NULL)
) STRICT;
CREATE INDEX ideasByUser ON ideas(authorId);
CREATE INDEX children ON ideas(parentId);
CREATE TABLE versions (
  ideaId INTEGER NOT NULL REFERENCES ideas,
  version INTEGER NOT NULL,
  updatedAt TEXT NOT NULL,
  payload TEXT NOT NULL CHECK(json_valid(payload)),
  PRIMARY KEY(ideaId,version)
) STRICT;
CREATE TABLE claims (
  id INTEGER PRIMARY KEY,
  userId INTEGER NOT NULL REFERENCES users,
  ideaId INTEGER NOT NULL, version INTEGER NOT NULL,
  status TEXT NOT NULL CHECK(status IN ('claimed','building','pending','changes','cancelled','approved')),
  createdAt TEXT NOT NULL,
  FOREIGN KEY(ideaId,version) REFERENCES versions
) STRICT;
CREATE UNIQUE INDEX activeClaims ON claims(ideaId,userId) WHERE status!='cancelled';
CREATE TABLE submissions (
  id INTEGER PRIMARY KEY,
  claimId INTEGER NOT NULL REFERENCES claims,
  parentId INTEGER REFERENCES submissions,
  createdAt TEXT NOT NULL,
  hidden INTEGER NOT NULL DEFAULT 0 CHECK(hidden IN(0,1)),
  payload TEXT NOT NULL CHECK(json_valid(payload))
) STRICT;
CREATE INDEX worksByClaim ON submissions(claimId);
CREATE TABLE reviews (
  id INTEGER PRIMARY KEY,
  submissionId INTEGER NOT NULL UNIQUE REFERENCES submissions,
  userId INTEGER NOT NULL REFERENCES users,
  result TEXT NOT NULL CHECK(result IN('approved','changes')),
  evidence TEXT NOT NULL,
  createdAt TEXT NOT NULL
) STRICT;
CREATE TABLE contributions (
  id INTEGER PRIMARY KEY,
  userId INTEGER NOT NULL REFERENCES users,
  ideaId INTEGER NOT NULL, version INTEGER NOT NULL,
  submissionId INTEGER REFERENCES submissions,
  action TEXT NOT NULL, createdAt TEXT NOT NULL,
  FOREIGN KEY (ideaId,version) REFERENCES versions
) STRICT;
CREATE INDEX contributionsByIdea ON contributions(ideaId);
CREATE TABLE favorites (
  userId INTEGER NOT NULL REFERENCES users,
  ideaId INTEGER NOT NULL REFERENCES ideas,
  PRIMARY KEY (userId,ideaId)
) STRICT;
CREATE TABLE reports (
  id INTEGER PRIMARY KEY,
  userId INTEGER NOT NULL REFERENCES users,
  ideaId INTEGER REFERENCES ideas,
  submissionId INTEGER REFERENCES submissions,
  reason TEXT NOT NULL,
  closed INTEGER NOT NULL DEFAULT 0 CHECK(closed IN(0,1)),
  createdAt TEXT NOT NULL,
  CHECK((ideaId IS NULL) != (submissionId IS NULL))
) STRICT;
CREATE TABLE logs (
  id INTEGER PRIMARY KEY,
  userId INTEGER REFERENCES users,
  action TEXT NOT NULL,
  createdAt TEXT NOT NULL
) STRICT;
CREATE VIEW works AS SELECT s.*, c.ideaId, c.userId, c.version AS seedVersion, coalesce(r.result,'pending') AS status
FROM submissions AS s JOIN claims AS c ON c.id=s.claimId LEFT JOIN reviews AS r ON r.submissionId=s.id;

CREATE TRIGGER keepContributions BEFORE UPDATE ON contributions BEGIN SELECT RAISE(ABORT,'immutable'); END;
CREATE TRIGGER noDeleteContributions BEFORE DELETE ON contributions BEGIN SELECT RAISE(ABORT,'immutable'); END;
CREATE TRIGGER keepLogs BEFORE UPDATE ON logs BEGIN SELECT RAISE(ABORT,'immutable'); END;
CREATE TRIGGER noDeleteLogs BEFORE DELETE ON logs BEGIN SELECT RAISE(ABORT,'immutable'); END;
