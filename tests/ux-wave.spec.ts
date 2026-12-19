import { test, expect, type Page } from '@playwright/test'

const field = (p: Page, name: string) => p.getByLabel(name, { exact: true })
const button = (p: Page, name: string) => p.getByRole('button', { name, exact: true })

async function register(p: Page, suffix: string) {
  await p.goto('/')
  await button(p, '登录').click()
  await button(p, '还没有账号？注册').click()
  await field(p, '昵称').fill('体验改进' + suffix)
  await field(p, '邮箱').fill('ux-' + suffix + '@example.invalid')
  await field(p, '密码').fill('ux-wave-tests-123')
  await button(p, '注册并登录').click()
  await expect(p.locator('.name')).toHaveText('体验改进' + suffix)
}

const criterion = {
  输入: '粘贴一段带日期的会议纪要',
  预期输出: '列出待办及截止日期',
  判定方法: '逐条对照纪要与待办列表',
  容忍范围: '不允许漏项',
  所需证据: '纪要与待办列表截图',
}

test('默认创意不误判；进度/报错同源；草稿自动保存与离开确认', async ({ page: p }, info) => {
  await p.setViewportSize({ width: 1366, height: 920 })
  await register(p, 'idea')

  await p.goto('/#/start')
  const idea =
    '做一个把会议纪要变成待办的提醒工具，最好还能按截止日期排好优先级，并在每天下班前汇总没有做完的事项。'
  await field(p, '我的想法').fill(idea)
  await button(p, '下一步').click()
  await expect(p.getByRole('radio', { name: '发布类型：创意 / 真实需求' })).toBeChecked()
  await field(p, '目标用户').fill('经常开会的人')
  await field(p, '当前进度').fill('只有一个想法')
  await field(p, '需要帮助').fill('找人一起把它做出来')
  await field(p, '使用场景和困难').fill('会开完了，但待办没人跟进。')
  await button(p, '下一步').click()
  await field(p, '验收条件1预期输出').fill('能列出今天没做完的待办')
  await field(p, '验收条件1判定方法').fill('对照会议纪要逐条检查')
  await button(p, '保存并完善草稿').click()
  await expect(p).toHaveURL(/edit\//)

  // 填写了“当前进度/需要帮助”的普通想法仍保持 idea，不会被判成半成品求助。
  await expect(field(p, '发布类型')).toHaveValue('idea')
  await expect(field(p, '半成品材料链接 *')).toHaveCount(0)
  await expect(field(p, '当前进度')).toHaveValue('只有一个想法')
  await expect(field(p, '需要帮助')).toHaveValue('找人一起把它做出来')
  await expect(field(p, '创意标题')).toHaveValue(/…$/)

  // 真实必填：标题/介绍/描述已填，分类/许可/验收条件未齐 -> 3 / 6。
  const progress = p.locator('.wf-progress')
  await expect(progress).toContainText('3 / 6')
  await expect(progress).toContainText('验收条件（第 1 项缺少：输入、所需证据）')
  await expect(progress).not.toContainText('当前进度')
  await expect(progress).not.toContainText('需要帮助')

  await button(p, '发布创意').click()
  const alert = p.locator('.wf-dock').getByRole('alert')
  await expect(alert).toContainText('请填写：')
  await expect(alert).toContainText('分类')
  await expect(alert).toContainText('使用许可')
  await expect(alert).toContainText('验收条件（第 1 项缺少：输入、所需证据）')
  await expect(alert).not.toContainText('当前进度')
  await expect(alert).not.toContainText('需要帮助')
  await expect(alert).not.toContainText('半成品材料链接')
  await expect(field(p, '验收条件1输入')).toHaveAttribute('aria-invalid', 'true')
  await expect(field(p, '验收条件1所需证据')).toHaveAttribute('aria-invalid', 'true')
  await expect(field(p, '验收条件1预期输出')).not.toHaveAttribute('aria-invalid', 'true')
  await p.screenshot({ path: info.outputPath('editor-validation.png') })

  // 已有草稿防抖自动保存到服务端。
  const title = await field(p, '创意标题').inputValue()
  const status = p.locator('.wf-save-status')
  await field(p, '创意标题').fill(title + '·修订')
  await expect(status).toContainText('未保存修改')
  await expect(status).toContainText('已自动保存', { timeout: 8000 })
  await p.reload()
  await expect(field(p, '创意标题')).toHaveValue(title + '·修订')
  await expect(p.locator('.wf-save-status')).toContainText('所有修改已保存')

  // 有未保存改动时，站内链接先确认；取消留在原页，确认才离开。
  await field(p, '创意标题').fill(title + '·修订2')
  await expect(p.locator('.wf-save-status')).toContainText('未保存修改')
  let message = ''
  p.once('dialog', async (dialog) => {
    message = dialog.message()
    await dialog.dismiss()
  })
  await p.locator('nav').getByText('创意广场').click()
  await expect(p).toHaveURL(/edit\//)
  expect(message).toContain('尚未保存')
  p.once('dialog', async (dialog) => {
    await dialog.accept()
  })
  await p.locator('nav').getByText('创意广场').click()
  await expect(p).toHaveURL(/#\/ideas/)
})

test('半成品求助只缺材料链接时精确报错；模板备份跨页恢复；窄屏吸底操作可见', async ({ page: p }, info) => {
  await p.setViewportSize({ width: 1366, height: 920 })
  await register(p, 'help')

  // 缺链接的求助：8 / 9，只点名材料链接，不点名已经填过的进度与需要帮助。
  await p.goto('/#/new')
  await field(p, '创意标题').fill('半成品求助精确校验')
  await field(p, '一句话介绍').fill('验证报错只列真实缺项')
  await field(p, '创意描述').fill('用于自动回归的测试草稿。')
  await field(p, '发布类型').selectOption('help')
  await field(p, '当前进度').fill('已有网页原型')
  await field(p, '需要帮助').fill('修复导出为 PDF 的问题')
  await field(p, '验收条件1输入').fill(criterion.输入)
  await field(p, '验收条件1预期输出').fill(criterion.预期输出)
  await field(p, '验收条件1判定方法').fill(criterion.判定方法)
  await field(p, '验收条件1容忍范围').fill(criterion.容忍范围)
  await field(p, '验收条件1所需证据').fill(criterion.所需证据)
  await field(p, '分类').selectOption({ label: '效率工具' })
  await field(p, '使用许可').selectOption('MIT')
  const progress = p.locator('.wf-progress')
  await expect(progress).toContainText('8 / 9')
  await expect(progress).toContainText('半成品材料链接')
  await expect(progress).not.toContainText('当前进度')
  await expect(progress).not.toContainText('需要帮助')

  await button(p, '发布创意').click()
  const alert = p.locator('.wf-dock').getByRole('alert')
  await expect(alert).toHaveText('请填写：半成品材料链接')
  await expect(field(p, '半成品材料链接 *')).toHaveAttribute('aria-invalid', 'true')
  await expect(field(p, '当前进度')).not.toHaveAttribute('aria-invalid', 'true')
  await expect(field(p, '需要帮助')).not.toHaveAttribute('aria-invalid', 'true')
  await field(p, '半成品材料链接 *').fill('https://example.invalid/prototype')
  await expect(progress).toContainText('9 / 9')
  await expect(progress).toContainText('必填项已齐，可以发布')
  await p.screenshot({ path: info.outputPath('help-ready.png') })

  // 非自动保存的编辑（模板）写本机备份；同一上下文另开页面能恢复。
  await p.goto('/#/template/0')
  const templateTitle = await field(p, '创意标题').inputValue()
  await field(p, '创意标题').fill(templateTitle + '·本机备份')
  const status = p.locator('.wf-save-status')
  await expect(status).toContainText('已在本机备份')

  const restored = await p.context().newPage()
  await restored.setViewportSize({ width: 390, height: 844 })
  await restored.goto('/#/template/0')
  const prompt = restored.locator('.wf-restore')
  await expect(prompt).toContainText('发现一份本机备份')
  await button(restored, '恢复备份').click()
  await expect(field(restored, '创意标题')).toHaveValue(templateTitle + '·本机备份')

  // 390 宽：操作坞固定在视口底部，不滚到长表单末尾也能看到发布入口。
  const dock = restored.locator('.wf-dock')
  await expect(dock).toBeVisible()
  await expect(dock.getByRole('button', { name: '发布创意', exact: true })).toBeVisible()
  await expect(dock.getByRole('button', { name: '保存草稿', exact: true })).toBeVisible()
  const box = await dock.boundingBox()
  expect(box).not.toBeNull()
  expect(box!.y).toBeGreaterThanOrEqual(0)
  expect(box!.y + box!.height).toBeLessThanOrEqual(844 + 1)
  await expect(restored.getByLabel('分类', { exact: true })).toBeVisible()
  expect(await restored.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBeTruthy()
  await restored.screenshot({ path: info.outputPath('mobile-dock.png') })
  await restored.close()
})

test('从完整表单新建草稿后，原地进入编辑态并自动保存', async ({ page: p }) => {
  await p.setViewportSize({ width: 1366, height: 920 })
  await register(p, 'manual')
  await p.goto('/#/new')
  await field(p, '创意标题').fill('新建草稿自动保存检查')
  await field(p, '一句话介绍').fill('验证手动保存后不会丢失草稿状态')
  await button(p, '保存草稿').click()
  await expect(p).toHaveURL(/edit\//)
  await expect(p.locator('main h1')).toHaveText('编辑草稿')
  const status = p.locator('.wf-save-status')
  await expect(status).toContainText('所有修改已保存')
  await field(p, '创意标题').fill('新建草稿自动保存检查·二改')
  await expect(status).toContainText('已自动保存', { timeout: 8000 })
  await p.reload()
  await expect(field(p, '创意标题')).toHaveValue('新建草稿自动保存检查·二改')
})
