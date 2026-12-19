import { DatabaseSync, backup } from 'node:sqlite'
import { existsSync, mkdirSync, mkdtempSync, writeFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { join } from 'node:path'

const base = fileURLToPath(new URL('../', import.meta.url))
const folder = join(base, '..', 'backups')
const names = ['public', 'relay', 'trial'].filter(name => existsSync(join(base, 'data', name + '.sqlite')))
if (!names.length) throw Error('没有可备份的数据库')
mkdirSync(folder, { recursive: true })
const dir = mkdtempSync(join(folder, new Date().toISOString().replace(/[:.]/g, '-') + '-'))
for (const name of names) {
  const target = join(dir, name + '.sqlite')
  const source = new DatabaseSync(join(base, 'data', name + '.sqlite'), { readOnly: true })
  try {
    await backup(source, target)
  } finally {
    source.close()
  }
  const check = new DatabaseSync(target, { readOnly: true })
  try {
    if (check.prepare('PRAGMA integrity_check').get().integrity_check !== 'ok' ||
        check.prepare('PRAGMA foreign_key_check').get()) throw Error(name + ' 备份未通过校验')
    console.log(name, 'OK')
  } finally {
    check.close()
  }
}
writeFileSync(join(dir, 'verified.json'), JSON.stringify({ names, verifiedAt: new Date().toISOString() }))
console.log(dir)
