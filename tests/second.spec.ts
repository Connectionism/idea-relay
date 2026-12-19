import { test, expect, type Page } from '@playwright/test'
import { spawn, execFileSync } from 'node:child_process'
import { once } from 'node:events'
import { mkdtemp, rm } from 'node:fs/promises'
import { join } from 'node:path'
import { tmpdir } from 'node:os'

const button = (p: Page, name: string) => p.getByRole('button', { name, exact: true })
const field = (p: Page, name: string) => p.getByLabel(name, { exact: true })

test('从一句话到登录保存，筛选状态返回时保留', async ({ page: p }, info) => {
  await p.setViewportSize({ width: 390, height: 844 })
  await p.goto('/')
  await p.getByRole('link', { name: '从一句话开始', exact: true }).click()
  const title = '把阅读笔记整理成一张时间表'
  await field(p, '我的想法').fill(title)
  await button(p, '下一步').click()
  await p.getByRole('radio', { name: '发布类型：半成品求助' }).check()
  await field(p, '目标用户').fill('读书会成员')
  await field(p, '当前进度').fill('已有笔记原型')
  await field(p, '需要帮助').fill('修复跨月排序')
  await field(p, '半成品材料链接').fill('https://example.invalid/prototype')
  await field(p, '使用场景和困难').fill('按日期整理自己选择的摘录。')
  await p.screenshot({ path: info.outputPath('guide.png') })
  await button(p, '下一步').click()
  await field(p, '验收条件1输入').fill('粘贴三条带日期的笔记')
  await field(p, '验收条件1预期输出').fill('检查后按日期排列成一张时间表。')
  await field(p, '验收条件1判定方法').fill('检查卡片按日期排列')
  await field(p, '验收条件1所需证据').fill('整理前后的对照截图')
  await p.screenshot({ path: info.outputPath('criteria-wizard.png') })
  await button(p, '登录后保存草稿').click()
  await button(p, '还没有账号？注册').click()
  await field(p, '昵称').fill('引导测试')
  await field(p, '邮箱').fill('guided@example.invalid')
  await field(p, '密码').fill('tests-only-9852')
  await button(p, '注册并登录').click()
  await expect(field(p, '验收条件1输入')).toHaveValue('粘贴三条带日期的笔记')
  await expect(field(p, '验收条件1预期输出')).toHaveValue('检查后按日期排列成一张时间表。')
  await expect(field(p, '验收条件1所需证据')).toHaveValue('整理前后的对照截图')
  await button(p, '保存并完善草稿').click()
  await expect(p).toHaveURL(/edit\//)
  await p.reload()
  await expect(field(p, '创意标题')).toHaveValue(title)
  await expect(field(p, '创意描述')).toHaveValue('按日期整理自己选择的摘录。')
  await expect(field(p, '验收条件1输入')).toHaveValue('粘贴三条带日期的笔记')
  await expect(field(p, '验收条件1预期输出')).toHaveValue('检查后按日期排列成一张时间表。')
  await expect(field(p, '验收条件1判定方法')).toHaveValue('检查卡片按日期排列')
  await expect(field(p, '验收条件1容忍范围')).toHaveValue('不允许误差')
  await expect(field(p, '验收条件1所需证据')).toHaveValue('整理前后的对照截图')
  await expect(field(p, '需要帮助')).toHaveValue('修复跨月排序')
  await expect(field(p, '当前进度')).toHaveValue('已有笔记原型')
  await expect(field(p, '发布类型')).toHaveValue('help')
  await field(p, '标签').fill('阅读,日期')
  await field(p, '使用许可').selectOption('MIT')
  await field(p, '半成品材料链接 *').fill('https://example.invalid/prototype')
  await field(p, '分类').selectOption({ label: '效率工具' })
  await button(p, '发布创意').click()
  await expect(p).toHaveURL(/idea\//)
  await p.goto('/#/ideas')
  await field(p, '搜索').fill('跨月排序')
  await expect(p.locator('.real').filter({hasText: title})).toContainText('已有笔记原型')
  await field(p, '搜索').fill('时间表')
  await p.getByRole('button', { name: /^待认领/ }).click()
  await field(p, '按标签').selectOption({ label: '日期' })
  await p.getByRole('link', { name: title, exact: true }).click()
  await expect(p).toHaveURL(/idea\//)
  await p.goBack()
  await expect(field(p, '搜索')).toHaveValue('时间表')
  await expect(field(p, '按标签')).toHaveValue('日期')
  await expect(p.getByRole('button', { name: /^待认领/ })).toHaveAttribute('aria-pressed', 'true')
  await button(p, '清除筛选').click()
  await expect(field(p, '搜索')).toHaveValue('')
  await p.screenshot({ path: info.outputPath('square.png'), fullPage: true })
  expect(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
  await p.getByRole('link', { name: '#日期', exact: true }).first().click()
  await expect(field(p, '按标签')).toHaveValue('日期')
  await p.setViewportSize({ width: 1366, height: 900 })
  await button(p, '清除筛选').click()
  await p.screenshot({ path: info.outputPath('desktop.png') })
})
test('独立运营库查看转化，处理举报并恢复创意', async ({ page: p, browser }, info) => {
  const dir = await mkdtemp(join(tmpdir(), 'relay-admin-'))
  const env = { ...process.env, PORT: '0', DB_PATH: join(dir, 'isolated.sqlite'), RELAY_ANTI_ABUSE: 'off' }
  const server = spawn(process.execPath, ['server/index.mjs'], { env, stdio: ['ignore', 'pipe', 'inherit'] })
  try {
    const url = String((await once(server.stdout, 'data'))[0]).trim()
    const post = async (path: string, data: object) => {
      const result = await p.request.post(url + '/api/' + path, {
        data,
        headers: { Origin: url, 'X-Relay': '1' },
      })
      expect(result.ok()).toBeTruthy()
      return result.json()
    }
    const user = { name: '运营测试', email: 'ops@example.invalid', password: 'isolated-operator-123' }
    await post('register', user)
    const { id } = await post('idea', {
      draft: false,
      title: '无障碍播客',
      category: '内容创作',
      summary: '为播客整理文字稿',
      description: '给音频添加字幕',
      criteria: [
        {
          input: '导入一段三分钟播客',
          expected: '支持导出字幕文本',
          method: '核对导出文件内容',
          tolerance: '允许 1 个字符误差',
          requiredEvidence: '导出文件与核对记录',
        },
      ],
      license: 'MIT',
    })
    await post('report', { targetId: id, kind: 'idea', reason: '隔离测试举报' })
    const claim = await post('claim', { ideaId: id })
    await post('claim-status', { id: claim.id, status: 'building' })
    await post('submit', {
      claimId: claim.id,
      title: '自做测试',
      description: '测试',
      usage: '复现',
      checklist: '导出成功',
      evidence: '文本',
      outcomes: [{ actual: '导出成功', evidence: '文本', status: 'passed' }],
      license: 'MIT',
      version: 'v1',
    })
    await p.goto(url + '/#/idea/' + id)
    await expect(p.getByText('原作者实现，须由指定核验者或其他管理员核验，不计入独立重构。')).toBeVisible()
    await expect(button(p, '验收成果')).toHaveCount(0)
    const reviewer = { name: '独立核验测试', email: 'reviewer@example.invalid', password: 'review-tests-123' }
    const { id: reviewerId } = await post('register', reviewer)
    const { submissions } = await (await p.request.get(url + '/api/state')).json()
    const change = { action: 'assign', target: submissions[0].id, reviewerId, reason: '仅限测试' }
    execFileSync(
      process.execPath,
      [
        '--input-type=module',
        '-e',
        "import {applyDecision} from './server/desk.mjs';applyDecision(JSON.parse(process.argv[1]))",
        JSON.stringify(change),
      ],
      { env },
    )
    await p.goto(url + '/#/me')
    await p.reload()
    await p.getByText('去验收', { exact: true }).click()
    await expect(p.getByText('本版本由你核验')).toBeVisible()
    await button(p, '核验成果').click()
    await field(p, '复现环境').fill('Edge 375 / Windows 11')
    await field(p, '第1项核验结果').selectOption('failed')
    await field(p, '第1项复现结果').fill('导出文件为空')
    await field(p, '第1项核验证据').fill('核对导出日志发现中断')
    await field(p, '核验意见').fill('测试复核导出')
    await button(p, '需要修改').click()
    await expect(p.getByText(/指定核验者核验 · 需要修改/)).toBeVisible()
    const author = await browser.newPage({ viewport: { width: 375, height: 810 } })
    try {
      const res = await author.request.post(url + '/api/login', {
        data: user,
        headers: { Origin: url, 'X-Relay': '1' },
      })
      expect(res.ok()).toBeTruthy()
      await author.goto(url + '/#/me')
      await author.getByText('去修改', { exact: true }).click()
      await expect(author.getByText('测试复核导出')).toBeVisible()
      await button(author, '重新提交成果').click()
      await expect(field(author, '版本号')).toHaveValue('v1')
      await field(author, '版本号').fill('v2')
      await field(author, '第1项证据').fill('已补充导出的样例文本')
      await button(author, '提交验收').click()
      await expect(author.getByRole('dialog')).toHaveCount(0)
      const state = await (await author.request.get(url + '/api/state')).json()
      const next = state.submissions.find((w: { status: string }) => w.status === 'pending')
      expect(next.id).not.toBe(change.target)
      await author.goto(url + '/#/me')
      const pending = author.getByRole('region', { name: '等待他人验收' })
      await expect(pending).toContainText('成果 #' + next.id)
      await expect(pending).toContainText('v2')
      await expect(pending).not.toContainText('v1')
      await author.screenshot({ path: info.outputPath('awaiting.png') })
      expect(await author.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
      execFileSync(
        process.execPath,
        [
          '--input-type=module',
          '-e',
          "import {applyDecision} from './server/desk.mjs';applyDecision(JSON.parse(process.argv[1]))",
          JSON.stringify({ ...change, target: next.id }),
        ],
        { env },
      )
      await p.goto(url + '/#/idea/' + id + '/' + next.id)
      await p.reload()
      const evidence = p.locator('details').filter({ hasText: '已补充导出的样例文本' })
      if ((await evidence.getAttribute('open')) === null) await evidence.locator('summary').click()
      await expect(p.getByText('已补充导出的样例文本')).toBeVisible()
      await expect(button(p, '核验成果')).toHaveCount(1)
      await p.goto(url + '/#/me')
      await expect(p.getByText('我的账号编号 #' + reviewerId, { exact: true })).toBeVisible()
      await p.getByText('去验收', { exact: true }).click()
      await button(p, '核验成果').click()
      await field(p, '复现环境').fill('Edge 375 / Windows 11')
      await field(p, '第1项复现结果').fill('导出文件包含三条字幕文本')
      await field(p, '第1项核验证据').fill('核对导出样例与记录一致')
      await field(p, '核验意见').fill('复核样例通过')
      await button(p, '验收通过').click()
      await expect(p.getByText('复核样例通过')).toBeVisible()
      await author.reload()
      await expect(author.getByText('我的账号编号 #' + state.me.id)).toBeVisible()
      await expect(pending).toHaveCount(0)
      await author.goto(url + '/#/idea/' + id + '/' + next.id)
      await expect(author.getByText('复核样例通过')).toBeVisible()
    } finally {
      await author.close()
    }
    execFileSync(process.execPath, ['server/admin.mjs', 'grant', user.email], { env })
    await post('login', user)
    await p.goto(url + '/#/admin')
    await expect(p.locator('.operations')).toContainText('协作转化')
    await expect(p.locator('.operations')).toContainText('验收通过率50%1 / 2')
    await button(p, '标为已处理').click()
    await expect(button(p, '重新打开')).toBeVisible()
    await button(p, '创意').click()
    await button(p, '精选 7 天').click()
    await expect(button(p, '取消精选')).toBeVisible()
    await button(p, '隐藏').click()
    await button(p, '恢复').click()
    await expect(button(p, '隐藏')).toBeVisible()
    await button(p, '审计').click()
    await expect(p.locator('.admin')).toContainText('恢复创意')
    await p.setViewportSize({ width: 375, height: 810 })
    await p.screenshot({ path: info.outputPath('ops.png') })
    expect(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
  } finally {
    if (server.exitCode === null && !server.signalCode) {
      const exit = once(server, 'exit')
      server.kill()
      await exit
    }
    await rm(dir, { recursive: true, force: true, maxRetries: 4, retryDelay: 250 })
  }
})
