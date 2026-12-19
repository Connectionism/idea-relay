import { test } from 'node:test'
import assert from 'node:assert/strict'
import { DatabaseSync } from 'node:sqlite'
import { execFileSync } from 'node:child_process'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'

test('002 → current twice keeps historical reviews, contributions and distinct rebuilds', t => {
  const dir = mkdtempSync(join(tmpdir(), 'relay-upgrade-'))
  const file = join(dir, 'fixture.sqlite')
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  const old = new DatabaseSync(file)
  try {
    old.exec('CREATE TABLE migrations(name TEXT PRIMARY KEY, appliedAt TEXT NOT NULL) STRICT')
    for (const name of ['001.sql', '002.sql']) {
      old.exec(readFileSync(new URL('../server/migrations/' + name, import.meta.url), 'utf8'))
      old.prepare('INSERT INTO migrations VALUES(?,?)').run(name, 'then')
    }
    old.exec(`
      INSERT INTO users(id,email,name,hash,salt,createdAt)
        VALUES(1,'a','a','-','-','then'), (2,'b','b','-','-','then');
      INSERT INTO ideas(id,authorId,createdAt,updatedAt,draft,version,payload)
        VALUES(1,1,'then','then',0,1,'{}');
      INSERT INTO versions VALUES(1,1,'then','{}');
      INSERT INTO claims VALUES(1,2,1,1,'approved','then');
      INSERT INTO submissions VALUES(1,1,NULL,'then',0,'{}');
      INSERT INTO reviews VALUES(1,1,1,'approved','original evidence','then');
      INSERT INTO contributions VALUES(1,2,1,1,1,'submitted','then');
    `)
  } finally {
    old.close()
  }
  for (let i = 0; i < 2; i++) {
    execFileSync(process.execPath, ['server/db.mjs'], { env: { ...process.env, DB_PATH: file } })
  }
  const db = new DatabaseSync(file, { readOnly: true })
  try {
    const review = db.prepare('SELECT * FROM reviews').get()
    assert.equal(review.capacity, 'legacy')
    assert.equal(review.evidence, 'original evidence')
    assert.equal(db.prepare('SELECT * FROM contributions').get().userId, 2)
    assert.equal(db.prepare('SELECT count(*) AS n FROM verified_rebuilds').get().n, 1)
    assert.equal(db.prepare('PRAGMA foreign_key_check').get(), undefined)
  } finally {
    db.close()
  }
})
