import { transaction, run, get, log } from './db.mjs'
const [mode, email] = process.argv.slice(2)
if (!['grant', 'revoke'].includes(mode) || !email) {
  console.error('用法 node server/admin.mjs grant|revoke 注册邮箱')
  process.exit(1)
}
transaction(() => {
  const user = get('SELECT id,disabled FROM users WHERE email=?', email.trim().toLowerCase())
  if (!user || user.disabled) throw new Error('未找到可用账号')
  run('UPDATE users SET admin=? WHERE id=?', Number(mode === 'grant'), user.id)
  run('DELETE FROM sessions WHERE userId=?', user.id)
  log(user.id, mode === 'grant' ? '本机授予管理员权限' : '本机撤销管理员权限')
  console.log('权限已更新，请重新登录')
})
