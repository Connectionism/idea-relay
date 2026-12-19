import { test, expect, type Page } from '@playwright/test'
const field = (p: Page, name: string) => p.getByLabel(name, { exact: true })
const button = (p: Page, name: string) => p.getByRole('button', { name, exact: true })
async function fits(p: Page) {
  expect(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBeTruthy()
}
async function register(p: Page, suffix: string) {
  await p.goto('/')
  await button(p, '登录').click()
  await button(p, '还没有账号？注册').click()
  await field(p, '昵称').fill('测试' + suffix)
  await field(p, '邮箱').fill(suffix + '@example.invalid')
  await field(p, '密码').fill('local-test-only-123')
  await button(p, '注册并登录').click()
  await expect(p.locator('.name')).toHaveText('测试' + suffix)
}
test('桌面和窄屏首页', async ({ page: p }, info) => {
  await p.goto('/')
  await expect(p.locator('.hero')).toBeVisible()
  for (const width of [1440, 1024, 768, 390, 320]) {
    await p.setViewportSize({ width, height: width > 800 ? 980 : 844 })
    await fits(p)
    if (width === 390 || width === 1440)
      await p.screenshot({ path: info.outputPath('home' + width + '.png') })
  }
  await button(p, '导航菜单').click()
  await p.locator('nav').getByText('创意广场').click()
  await expect(p.locator('main h1')).toHaveText('创意广场')
  await fits(p)
})
for (const width of [1366, 390]) {
  test('发布、发现、认领、提交、核验与衍生 ' + width, async ({ browser }, info) => {
    const errors: string[] = []
    const pages = await Promise.all(
      ['A', 'B', 'C'].map(async (who) => {
        const p = await browser.newPage({
          viewport: { width, height: 880 },
          isMobile: width < 500,
          hasTouch: width < 500,
        })
        p.on('pageerror', (e) => errors.push(e.message))
        await register(p, who + width)
        return p
      }),
    )
    const [a, b, c] = pages,
      title = '测试创意 ' + width
    const shot = async (p: Page, name: string) => {
      await fits(p)
      await p.screenshot({ path: info.outputPath(name + '.png'), fullPage: true })
    }
    await a.locator('.tools .primary').click()
    await field(a, '创意标题').fill(title)
    await button(a, '保存草稿').click()
    await expect(a).toHaveURL(/edit/)
    await a.reload()
    await expect(field(a, '创意标题')).toHaveValue(title)
    await b.goto('/#/ideas')
    await expect(b.getByText(title, { exact: true })).toHaveCount(0)
    for (const [label, text] of Object.entries({
      一句话介绍: '本地验收的测试用例',
      创意描述: '**离线**记录阅读时间。',
      验收条件1输入: '完成一分钟专注并打开周视图',
      验收条件1预期输出: '可展示本周总时长',
      验收条件1判定方法: '对照专注记录与周汇总',
      验收条件1容忍范围: '不允许误差',
      验收条件1所需证据: '周汇总截图',
    }))
      await field(a, label).fill(text)
    await field(a, '使用许可').selectOption('MIT')
    await field(a, '分类').selectOption({ label: '效率工具' })
    await shot(a, 'editor')
    await button(a, '预览').click()
    await a.getByRole('dialog').getByRole('button', { name: '发布创意' }).click()
    await expect(a).toHaveURL(/idea\//)
    await expect(a.locator('main h1')).toHaveText(title)
    await b.reload()
    await field(b, '搜索').fill(title)
    await b.getByRole('link', { name: title, exact: true }).click()
    await button(b, '收藏').click()
    await expect(button(b, '已收藏')).toBeVisible()
    await button(b, '认领创意').click()
    await field(b, '实现计划').fill('实现离线阅读计时器并逐项自测，提交截图和复现代码')
    await field(b, '预计周期').fill('3')
    await field(b, '自测与验收方式').fill('按验收条件逐项复现并保存截图和计时证据')
    await button(b, '提交认领').click()
    await expect(b.getByRole('dialog')).toHaveCount(0)
    await button(b, '开始开发').click()
    await button(b, '提交成果').click()
    for (const [label, text] of Object.entries({
      成果名称: '测试阅读器' + width,
      版本号: '1.0',
      实现说明: '本机计时',
      复现步骤: '点击开始，等待一分钟后结束',
      第1项实际结果: '本周时长已汇总',
      第1项证据: '阅读记录为一分钟，周汇总为一分钟',
    }))
      await field(b, label).fill(text)
    await field(b, '第1项自测结果').selectOption('passed')
    await field(b, '使用许可').selectOption('MIT')
    await shot(b, 'submit')
    await button(b, '提交验收').click()
    await expect(b.getByRole('dialog')).toHaveCount(0)
    await expect(b.locator('.tools .todo-badge')).toHaveCount(0)
    await a.reload()
    const badge = a.locator('.tools .todo-badge')
    await expect(badge).toHaveText('1')
    await expect(badge).toHaveAttribute('aria-label', '待我处理 1 项')
    await fits(a)
    await shot(a, 'todo-badge')
    await a.locator('.tools .name').click()
    await a.getByRole('region', { name: '待我处理' }).getByText('去验收').click()
    await button(a, '验收成果').click()
    await field(a, '复现环境').fill('Edge 1366 / Windows 11')
    await field(a, '第1项复现结果').fill('计时正常，周汇总显示一分钟')
    await field(a, '第1项核验证据').fill('核对截图与记录一致')
    await field(a, '验收意见').fill('复现计时，汇总结果正确')
    await button(a, '验收通过').click()
    await expect(a.getByRole('dialog')).toHaveCount(0)
    await expect(a.getByText('复现计时，汇总结果正确')).toBeVisible()
    await expect(a.getByText('计时正常，周汇总显示一分钟')).toBeVisible()
    await expect(a.locator('.tools .todo-badge')).toHaveCount(0)
    await a.goto('/#/')
    await expect(a.locator('.card.real .stage').filter({ hasText: '已验收' }).first()).toBeVisible()
    await c.goto('/#/gallery')
    await c.getByText('测试阅读器' + width, { exact: false }).click()
    await expect(c.getByText(/受保护的交付包/)).toBeVisible()
    await shot(c, 'detail')
    await c.getByText('基于成果再创作').click()
    await field(c, '创意标题').fill('衍生' + width)
    for (const label of [
      '一句话介绍',
      '创意描述',
      '验收条件1输入',
      '验收条件1预期输出',
      '验收条件1判定方法',
      '验收条件1容忍范围',
      '验收条件1所需证据',
    ])
      await field(c, label).fill('测试衍生内容')
    await field(c, '使用许可').selectOption('MIT')
    await button(c, '发布创意').click()
    await expect(c.getByText('源自 ' + title, { exact: false })).toBeVisible()
    await fits(c)
    const tree = c.getByRole('region', { name: '创意演化' })
    await expect(tree.locator('.ln-above')).toHaveCount(2)
    await expect(tree.locator('.ln-here')).toContainText('衍生' + width)
    await tree.getByRole('link', { name: title, exact: true }).click()
    await expect(tree.locator('.ln-child')).toHaveCount(2)
    await expect(tree.locator('[data-depth="2"]')).toContainText('衍生' + width)
    await shot(c, 'lineage')
    await c.evaluate(() =>
      Object.defineProperty(navigator, 'clipboard', {
        value: {
          writeText: async (text: string) => {
            document.body.dataset.copied = text
          },
        },
      }),
    )
    await button(c, '复制成果链接').click()
    const copied = await c.locator('body').getAttribute('data-copied')
    await tree.getByRole('link', { name: '测试阅读器' + width, exact: true }).click()
    await expect(c.locator('article[id^=work-]').first()).toBeInViewport()
    expect(c.url()).toBe(copied)
    expect(errors).toEqual([])
    for (const p of pages) await p.context().close()
  })
}

test('模板、资料、举报、退出和重新登录', async ({ page: p }) => {
  await p.setViewportSize({ width: 375, height: 800 })
  await register(p, 'profile')
  await p.locator('.name').click()
  await button(p, '编辑资料').click()
  await field(p, '简介').fill('测试个人简介')
  await button(p, '保存资料').click()
  await expect(p.getByText('测试个人简介', { exact: true })).toBeVisible()
  await p.locator('header .logo').click()
  await p.locator('.sample').first().click()
  await p.getByText('使用这个模板').click()
  await button(p, '发布创意').click()
  await expect(p.getByRole('alert')).toContainText('使用许可')
  for (const [label, text] of Object.entries({
    验收条件1输入: '导入一分钟语音',
    验收条件1判定方法: '对照原文与摘要',
    验收条件1容忍范围: '不允许误差',
    验收条件1所需证据: '摘要与时间戳截图',
  }))
    await field(p, label).fill(text)
  await field(p, '使用许可').selectOption('MIT')
  await button(p, '发布创意').click()
  await expect(p).toHaveURL(/idea\//)
  await button(p, '举报创意').click()
  await field(p, '举报原因').fill('测试记录')
  await button(p, '提交举报').click()
  await expect(p.getByText('举报已提交')).toBeVisible()
  await p.locator('.name').click()
  await button(p, '退出登录').click()
  await expect(p.locator('.hero')).toBeVisible()
  await expect(p.getByRole('dialog')).toHaveCount(0)
  await button(p, '登录').click()
  await field(p, '邮箱').fill('profile@example.invalid')
  await field(p, '密码').fill('local-test-only-123')
  await p.getByRole('dialog').getByRole('button', { name: '登录', exact: true }).click()
  await p.locator('.name').click()
  await expect(p.getByText('测试个人简介', { exact: true })).toBeVisible()
  await fits(p)
})
