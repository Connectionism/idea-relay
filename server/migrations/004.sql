ALTER TABLE users ADD COLUMN emailVerified INTEGER NOT NULL DEFAULT 0 CHECK(emailVerified IN(0,1));
ALTER TABLE users ADD COLUMN sandbox INTEGER NOT NULL DEFAULT 0 CHECK(sandbox IN(0,1));
CREATE TABLE auth_codes (
  id INTEGER PRIMARY KEY,
  userId INTEGER NOT NULL REFERENCES users,
  kind TEXT NOT NULL CHECK(kind IN('verify','reset')),
  digest TEXT NOT NULL,
  expiresAt INTEGER NOT NULL,
  usedAt TEXT
) STRICT;
CREATE INDEX authCodesByUser ON auth_codes(userId,kind);
CREATE TABLE comments (
  id INTEGER PRIMARY KEY,
  ideaId INTEGER NOT NULL REFERENCES ideas,
  userId INTEGER NOT NULL REFERENCES users,
  body TEXT NOT NULL,
  hidden INTEGER NOT NULL DEFAULT 0 CHECK(hidden IN(0,1)),
  createdAt TEXT NOT NULL
) STRICT;
CREATE INDEX commentsByIdea ON comments(ideaId);
CREATE TABLE notifications (
  id INTEGER PRIMARY KEY,
  userId INTEGER NOT NULL REFERENCES users,
  body TEXT NOT NULL,
  link TEXT NOT NULL,
  createdAt TEXT NOT NULL,
  readAt TEXT
) STRICT;
CREATE INDEX notificationsByUser ON notifications(userId,readAt);
CREATE TABLE review_requests (
  submissionId INTEGER PRIMARY KEY REFERENCES submissions,
  userId INTEGER NOT NULL REFERENCES users,
  note TEXT NOT NULL,
  createdAt TEXT NOT NULL
) STRICT;
