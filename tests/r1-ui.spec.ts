import { test, expect, type Page } from '@playwright/test'
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { mkdtemp, rm } from 'node:fs/promises'
import { join } from 'node:path'
import { tmpdir } from 'node:os'

const button = (p: Page, name: string) => p.getByRole('button', { name, exact: true })
const field = (p: Page, name: string) => p.getByLabel(name, { exact: true })
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAusB9Y9ZbQAAAABJRU5ErkJggg==', 'base64')

test('R1 界面：上传附件、受保护材料授权、认领承诺与签到、逐项核验、官方令牌', async ({ browser }, info) => {
  const dir = await mkdtemp(join(tmpdir(), 'relay-r1-ui-'))
  const env = { ...process.env, DB_PATH: join(dir, 'ui.sqlite'), UPLOAD_DIR: join(dir, 'uploads'), PORT: '0', RELAY_ANTI_ABUSE: 'on', RELAY_RAPID_CLAIM_MS: '0' }
  const server = spawn(process.execPath, ['server/index.mjs'], { env, stdio: ['ignore', 'pipe', 'inherit'] })
  const origin = String((await once(server.stdout, 'data'))[0]).trim()
  const ctxA = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true })
  const ctxB = await browser.newContext({ viewport: { width: 1366, height: 900 } })
  const a = await ctxA.newPage()
  const b = await ctxB.newPage()
  const errors: string[] = []
  for (const p of [a, b]) p.on('pageerror', (e) => errors.push(e.message))
  const register = async (p: Page, name: string, email: string) => {
    await p.goto(origin + '/')
    await button(p, '登录').click()
    await button(p, '还没有账号？注册').click()
    await field(p, '昵称').fill(name)
    await field(p, '邮箱').fill(email)
    await field(p, '密码').fill('local-test-only-123')
    await button(p, '注册并登录').click()
    await expect(p.locator('.name')).toHaveText(name)
  }
  try {
    await register(a, '作者甲', 'ui-a@example.invalid')
    await a.goto(origin + '/#/new')
    await field(a, '创意标题').fill('跨屏休息提醒原型求助')
    await field(a, '一句话介绍').fill('已有桌面计时原型，需要补齐跨屏提醒稳定性并交付截图')
    await field(a, '发布类型').selectOption('help')
    await field(a, '当前进度').fill('已有桌面计时原型，可以切换工作休息')
    await field(a, '需要帮助').fill('修复跨屏提醒延迟并补充稳定性验证')
    await field(a, '半成品材料链接 *').fill('https://example.invalid/prototype')
    await field(a, '创意描述').fill('这是一个已经有桌面计时原型的半成品，需要实现者补齐跨屏提醒和稳定性验证，并交付截图与复现代码。')
    for (const [label, text] of Object.entries({
      验收条件1输入: '打开计时器并完成一分钟专注',
      验收条件1预期输出: '到点后跨屏弹出提醒',
      验收条件1判定方法: '在 Edge 中实际运行并核对提醒',
      验收条件1容忍范围: '提醒延迟不超过 1 秒',
      验收条件1所需证据: '运行截图与日志',
    }))
      await field(a, label).fill(text)
    await field(a, '来源类型').selectOption('original')
    await field(a, 'AI 辅助说明').fill('未使用 AI 生成内容')
    await field(a, '使用许可').selectOption('MIT')
    await field(a, '分类').selectOption('效率工具')
    await field(a, '附件可见范围').selectOption('public')
    await a.locator('input[type=file]').setInputFiles({ name: '原型预览.png', mimeType: 'image/png', buffer: PNG })
    await expect(a.locator('.pending-files')).toContainText('原型预览.png')
    await field(a, '附件可见范围').selectOption('protected')
    await a.locator('input[type=file]').setInputFiles({ name: '源码说明.md', mimeType: 'text/markdown', buffer: Buffer.from('# 私有原型说明\n\n仅授权认领者查看。') })
    await expect(a.locator('.pending-files')).toContainText('源码说明.md')
    await a.screenshot({ path: info.outputPath('editor-mobile.png'), fullPage: true })
    expect(await a.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
    await button(a, '发布创意').click()
    await expect(a).toHaveURL(/idea\//)
    await expect(a.getByRole('img', { name: '原型预览.png' })).toBeVisible()
    await expect(a.getByText('源码说明.md').first()).toBeVisible()

    await register(b, '实现者乙', 'ui-b@example.invalid')
    await b.goto(a.url())
    await expect(b.getByRole('img', { name: '原型预览.png' })).toBeVisible()
    await expect(b.getByText('源码说明.md')).toHaveCount(0)
    await button(b, '认领创意').click()
    await field(b, '实现计划').fill('先复现提醒延迟问题，再修复跨屏通知并准备交付截图与测试记录')
    await field(b, '预计周期').fill('3')
    await field(b, '自测与验收方式').fill('按验收条件在 Edge 逐项复现并保存截图日志与说明')
    await button(b, '提交认领').click()
    await expect(b.getByRole('dialog')).toHaveCount(0)
    await expect(b.getByText(/当前尚未获得授权/)).toBeVisible()
    await expect(b.getByText('源码说明.md')).toHaveCount(0)

    await a.reload()
    await button(a, '授权查看受保护材料').click()
    await expect(a.getByRole('button', { name: '撤销材料授权', exact: true })).toBeVisible()
    await b.reload()
    await expect(b.getByText('源码说明.md').first()).toBeVisible()
    await button(b, '更新进度').click()
    await field(b, '进度说明').fill('已复现延迟问题并完成修复初稿，下一步补跨屏截图')
    await button(b, '提交进度').click()
    await expect(b.getByRole('dialog')).toHaveCount(0)
    await expect(b.getByText(/已更新进度 1 次/)).toBeVisible()
    await button(b, '开始开发').click()
    await button(b, '提交成果').click()
    const dialog = b.getByRole('dialog')
    await field(b, '成果名称').fill('休息提醒 v1 交付包')
    await field(b, '版本号').fill('1.0')
    await field(b, '实现说明').fill('补齐跨屏提醒并通过本地一分钟计时验证')
    await field(b, '复现步骤').fill('运行后开始一分钟计时，等待提醒并检查截图')
    await field(b, '第1项自测结果').selectOption('passed')
    await field(b, '第1项实际结果').fill('计时结束一秒内出现跨屏提醒')
    await field(b, '第1项证据').fill('见交付截图与运行日志')
    await field(b, '使用许可').selectOption('MIT')
    await field(b, '来源类型').selectOption('original')
    await field(b, '第三方依赖与素材').fill('无第三方依赖')
    await field(b, 'AI 辅助说明').fill('未使用 AI 生成代码')
    await dialog.locator('input[type=file]').setInputFiles({ name: '交付截图.png', mimeType: 'image/png', buffer: PNG })
    await expect(dialog.locator('.pending-files')).toContainText('交付截图.png')
    await b.screenshot({ path: info.outputPath('submit-desktop.png'), fullPage: true })
    await button(b, '提交验收').click()
    await expect(b.getByRole('dialog')).toHaveCount(0)

    await a.reload()
    await button(a, '验收成果').click()
    const review = a.getByRole('dialog')
    await expect(review.getByText('交付截图.png').first()).toBeVisible()
    await field(a, '复现环境').fill('Edge 1366 / Windows 11')
    await field(a, '第1项复现结果').fill('计时与跨屏提醒均正常')
    await field(a, '第1项核验证据').fill('核对交付截图与运行日志一致')
    await field(a, '验收意见').fill('按验收条件逐项复现通过')
    await button(a, '验收通过').click()
    await expect(a.getByRole('dialog')).toHaveCount(0)
    await expect(a.getByText('发起人已接受').first()).toBeVisible()
    await expect(a.getByText('计时与跨屏提醒均正常')).toBeVisible()

    await b.goto(origin + '/#/me')
    await b.reload()
    await expect(b.getByText(/可信账号/).first()).toBeVisible()
    await field(b, '令牌名称').fill('走查发布助手')
    await button(b, '创建令牌').click()
    await expect(b.locator('.wf-policy code')).toContainText('ir_agent_')
    await expect(b.getByText('走查发布助手').first()).toBeVisible()
    await b.screenshot({ path: info.outputPath('me-agent-panel.png'), fullPage: true })
    expect(await b.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
    expect(errors).toEqual([])
  } finally {
    await ctxA.close()
    await ctxB.close()
    if (server.exitCode === null && !server.signalCode) {
      const exit = once(server, 'exit')
      server.kill()
      await exit
    }
    await rm(dir, { recursive: true, force: true, maxRetries: 4, retryDelay: 250 })
  }
})
