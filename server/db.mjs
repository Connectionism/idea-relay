import { DatabaseSync } from 'node:sqlite'
import { mkdirSync, readFileSync, readdirSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

export const base = fileURLToPath(new URL('../', import.meta.url))
const path = process.env.DB_PATH || resolve(base, 'data/relay.sqlite')
if (path !== ':memory:') mkdirSync(dirname(path), { recursive: true })

const db = new DatabaseSync(path)
db.exec('PRAGMA busy_timeout=5000; PRAGMA foreign_keys=ON; PRAGMA journal_mode=WAL;')
export const get = (sql, ...args) => db.prepare(sql).get(...args)
export const all = (sql, ...args) => db.prepare(sql).all(...args)
export const run = (sql, ...args) => db.prepare(sql).run(...args).lastInsertRowid
export const now = () => new Date().toISOString()
export const log = (userId, action) =>
  run('INSERT INTO logs(userId,action,createdAt) VALUES(?,?,?)', userId, action, now())

// The callback must be synchronous, with no pending I/O inside a transaction.
export function transaction(fn, read = false) {
  db.exec(read ? 'BEGIN' : 'BEGIN IMMEDIATE')
  try {
    const result = fn()
    db.exec('COMMIT')
    return result
  } catch (error) {
    db.exec('ROLLBACK')
    throw error
  }
}

transaction(() => {
  db.exec('CREATE TABLE IF NOT EXISTS migrations (name TEXT PRIMARY KEY, appliedAt TEXT NOT NULL) STRICT;')
  const dir = resolve(base, 'server/migrations')
  for (const name of readdirSync(dir)
    .filter((f) => /^\d+.*\.sql$/.test(f))
    .sort()) {
    if (get('SELECT 1 FROM migrations WHERE name=?', name)) continue
    db.exec(readFileSync(resolve(dir, name), 'utf8'))
    run('INSERT INTO migrations VALUES(?,?)', name, now())
  }
})
