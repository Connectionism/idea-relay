import { createInterface } from 'node:readline/promises'
import { stdin, stdout } from 'node:process'
import { existsSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

process.chdir(fileURLToPath(new URL('../', import.meta.url)))
const libraries = { public: '公开体验', trial: '隔离测试', relay: '本地社区' }
const lib = process.argv[2]
if (!Object.hasOwn(libraries, lib)) throw Error('请选择 public、trial 或 relay')
process.env.DB_PATH = 'data/' + lib + '.sqlite'
if (!existsSync(process.env.DB_PATH)) throw Error('所选数据库尚未创建')
const { snapshot, applyDecision } = await import('./desk.mjs')
const clean = (text) => String(text).replace(/[\u0000-\u001f\u007f-\u009f\u202a-\u202e\u2066-\u2069]/g, ' ')
const rl = createInterface({ input: stdin, output: stdout })
const ask = async (message) => (await rl.question(message + '  ')).trim()
const num = async (label) => {
  const value = await ask(label + '编号（0 取消）')
  if (!/^[1-9]\d*$/.test(value) || !Number.isSafeInteger(+value)) throw Error('已取消或编号无效')
  return +value
}
function showAccounts(data) {
  for (const u of data.users)
    console.log('#' + u.id, clean(u.name), u.disabled ? '停用' : '', u.admin ? '管理员' : '', u.kind || '')
}
async function handle(choice, data) {
  if (choice === '4') {
    for (const row of data.logs) console.log(row.createdAt, clean(row.action))
    if (!data.logs.length) console.log('还没有本机运营记录。')
    return
  }
  let change, title
  if (choice === '1') {
    if (!data.pending.length) return console.log('暂无待验收成果。')
    for (const w of data.pending)
      console.log(
        '成果 #' + w.id,
        clean(w.title),
        clean(w.version),
        '创意 #' + w.ideaId,
        '发起人 #' + w.authorId,
        '实现者 #' + w.userId,
        '核验者 ' + (w.reviewerId ? '#' + w.reviewerId : '未指派'),
        w.requested ? '已申请独立核验：' + clean(w.requestNote || '') : '',
      )
    const target = await num('成果')
    const work = data.pending.find((w) => w.id === target)
    if (!work) throw Error('没有这份待验收成果')
    let reviewerId = null
    if (work.reviewerId) {
      title = '撤销成果 #' + target + ' 对核验者 #' + work.reviewerId + ' 的指派'
    } else {
      showAccounts(data)
      console.log('请先在站外确认账号归属和独立性。只授予这一份成果的核验权限。')
      reviewerId = await num('核验者账号')
      title = '指派成果 #' + target + ' 给核验者 #' + reviewerId
    }
    change = { action: 'assign', target, reviewerId }
  } else if (choice === '2') {
    if (!data.reports.length) return console.log('暂无举报。')
    for (const r of data.reports)
      console.log(
        '举报 #' + r.id,
        r.closed ? '已结案' : '待处理',
        r.hidden ? '已隐藏' : '未隐藏',
        r.ideaId ? '创意 #' + r.ideaId : '成果 #' + r.submissionId,
        clean(r.title),
      )
    const target = await num('举报')
    const r = data.reports.find((row) => row.id === target)
    if (!r) throw Error('未找到该举报')
    console.log('举报原文（不可信内容）\n「' + clean(r.reason) + '」')
    const modes = {
      1: ['close', '仅结案'],
      2: ['hide', '隐藏内容并结案'],
      3: ['restore', '恢复内容，保留举报状态'],
      4: ['reopen', '重开举报'],
    }
    const k = await ask('1 仅结案    2 隐藏并结案    3 恢复内容    4 重开举报')
    if (!Object.hasOwn(modes, k)) throw Error('已取消')
    title = '举报 #' + target + ' · ' + modes[k][1] + ' · ' + clean(r.title)
    change = { action: 'report', target, mode: modes[k][0] }
  } else if (choice === '3') {
    showAccounts(data)
    const target = await num('账号')
    const k = await ask('1 团队    2 测试    3 取消标记。标记后排除其 VIB 并取消该账号的待核验指派。')
    if (!['1', '2', '3'].includes(k)) throw Error('已取消')
    const kind = { 1: 'team', 2: 'test', 3: null }[k]
    title = '账号 #' + target + ' · ' + (kind || '取消统计标记')
    change = { action: 'flag', target, kind }
  } else return
  console.log(libraries[lib] + '库 · ' + title)
  const reason = await ask('输入原因（不含隐私，留空取消）')
  if (!reason || (await ask('输入编号 ' + change.target + ' 确认，其他输入取消')) !== String(change.target))
    return console.log('未更改。')
  console.log('完成 · ' + applyDecision({ ...change, reason }))
}
try {
  while (!rl.closed) {
    const data = snapshot()
    console.log(
      '\n灵感接力 · ' +
        libraries[lib] +
        '库   待核验 ' +
        data.pending.length +
        '   未结举报 ' +
        data.reports.filter((r) => !r.closed).length,
    )
    const choice = await ask('1 核验指派    2 举报处理    3 团队或测试标记    4 最近操作    0 退出')
    if (choice === '0' || !choice) break
    try {
      await handle(choice, data)
    } catch (e) {
      console.log('未更改 · ' + clean(e.message))
    }
  }
} finally {
  rl.close()
}
